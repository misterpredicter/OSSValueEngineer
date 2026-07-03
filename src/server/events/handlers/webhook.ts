/**
 * Webhook delivery (CA9) — the DomainEvent outbox fan-out to external HTTP endpoints, with
 * HMAC-signed payloads, exponential-backoff retry, and a dead-letter terminal state after 6
 * failed attempts.
 *
 * Wiring:
 *   1. `registerWebhookFanout()` registers a `'*'` DomainEvent handler that, for every dispatched
 *      event, enqueues a `WebhookDelivery{status:'pending'}` row per active endpoint subscribed to
 *      the event type. This runs inside the outbox sweep (at-least-once).
 *   2. `processWebhookDeliveries()` — a scheduler-driven sweep — picks up due deliveries
 *      (`pending`/`retrying` with `nextAttempt <= now`), signs + sends each via an injected
 *      `WebhookSender`, and advances the row: `delivered` on 2xx, else `retrying` with backoff,
 *      finally `dead_letter` once `attempts` reaches `MAX_ATTEMPTS`.
 *
 * The HTTP sender is INJECTED (not a hard import of CA10's `safeFetch`, which is a separate
 * workstream): production wires `safeFetch` in; tests inject a deterministic stub. Signing is
 * HMAC-SHA256 over the canonical JSON body so a receiver can verify integrity + origin.
 */

import { hmac } from "@noble/hashes/hmac";
import { sha256 } from "@noble/hashes/sha2";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils";
import { canonicalize } from "@/lib/canonicalize";
import type { TenantRepo } from "../../db/tenantRepo";
import type { Clock } from "@/lib/clock";
import type { IdGen } from "@/lib/ids";
import { registerDomainEventHandler } from "../outbox";
import type { DomainEventHandler } from "../types";

export const MAX_ATTEMPTS = 6;
/** Backoff schedule (ms) indexed by attempt count already made. Caps at the last entry. */
export const BACKOFF_MS = [1_000, 5_000, 30_000, 120_000, 600_000, 3_600_000];

export type DeliveryStatus = "pending" | "retrying" | "delivered" | "dead_letter";

export interface WebhookEndpointRow {
  id: string;
  workspaceId: string;
  url: string;
  secretRef: string;
  eventTypes: string; // space/comma-separated, or "*"
  active: boolean;
}

export interface WebhookDeliveryRow {
  id: string;
  endpointId: string;
  eventId: string;
  eventType: string;
  payloadJson: unknown;
  status: DeliveryStatus;
  attempts: number;
  nextAttempt: Date | null;
  lastError: string | null;
}

/** The injected HTTP sender. Returns the delivered status (>=200 && <300 ⇒ ok). */
export interface SendResult {
  ok: boolean;
  status?: number;
  error?: string;
}
export type WebhookSender = (args: {
  url: string;
  body: string;
  headers: Record<string, string>;
}) => Promise<SendResult>;

/** HMAC-SHA256 hex signature of `body` under `secret`. */
export function signPayload(secret: string, body: string): string {
  return bytesToHex(hmac(sha256, utf8ToBytes(secret), utf8ToBytes(body)));
}

/** Does an endpoint's `eventTypes` subscription match this event type? `*` matches all. */
export function endpointMatches(eventTypes: string, type: string): boolean {
  const set = eventTypes
    .split(/[\s,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  return set.includes("*") || set.includes(type);
}

/**
 * The `'*'` DomainEvent handler: enqueue one delivery row per subscribed active endpoint.
 * Idempotent per (endpoint,event): re-running the sweep won't double-enqueue.
 */
export const webhookFanoutHandler: DomainEventHandler = async (event, ctx) => {
  const endpoints = await ctx.repo.findMany<WebhookEndpointRow>(
    "WebhookEndpoint",
    event.workspaceId,
    { active: true },
    {},
  );
  for (const ep of endpoints) {
    if (!endpointMatches(ep.eventTypes, event.type)) continue;
    const existing = await ctx.repo.findFirstChild<{ id: string }>("WebhookDelivery", {
      endpointId: ep.id,
      eventId: event.id,
    });
    if (existing) continue;
    await ctx.repo.createChild("WebhookDelivery", {
      id: ctx.idGen.next(),
      endpointId: ep.id,
      eventId: event.id,
      eventType: event.type,
      payloadJson: (event.payloadJson ?? {}) as object,
      status: "pending",
      attempts: 0,
      nextAttempt: ctx.clock.date(),
    });
  }
};

/** Register the fan-out handler on the outbox. Returns an unregister fn. */
export function registerWebhookFanout(): () => void {
  return registerDomainEventHandler("*", webhookFanoutHandler);
}

// ── Registration (webhooks:admin) ────────────────────────────────────
// Endpoint CRUD provisioning lives in `src/server/services/webhookService.ts` so it runs the
// full audited kernel pipeline (a webhook endpoint is the delivery sink for all business-data
// events; its lifecycle must be audited). Only the delivery/HMAC/retry logic remains here.

interface ProcessDeps {
  repo: TenantRepo;
  clock: Clock;
  idGen: IdGen;
  sender: WebhookSender;
  /** Resolve an endpoint's signing secret from its `secretRef`. Defaults to using the ref itself. */
  resolveSecret?: (endpoint: WebhookEndpointRow) => Promise<string> | string;
}

/**
 * Attempt one delivery. Signs the canonical body, sends, and advances the row. On failure it
 * either schedules a retry (backoff) or, once `MAX_ATTEMPTS` is reached, moves to `dead_letter`.
 * Returns the resulting status.
 */
export async function attemptDelivery(
  delivery: WebhookDeliveryRow,
  endpoint: WebhookEndpointRow,
  deps: ProcessDeps,
): Promise<DeliveryStatus> {
  const secret = (await (deps.resolveSecret?.(endpoint) ?? endpoint.secretRef)) as string;
  const envelope = {
    id: delivery.id,
    type: delivery.eventType,
    eventId: delivery.eventId,
    data: delivery.payloadJson,
  };
  const body = canonicalize(envelope);
  const timestamp = String(deps.clock.now());
  const signature = signPayload(secret, `${timestamp}.${body}`);

  let result: SendResult;
  try {
    result = await deps.sender({
      url: endpoint.url,
      body,
      headers: {
        "content-type": "application/json",
        "OpenValue-Webhook-Id": delivery.id,
        "OpenValue-Event": delivery.eventType,
        "OpenValue-Timestamp": timestamp,
        "OpenValue-Signature": `sha256=${signature}`,
      },
    });
  } catch (err) {
    result = { ok: false, error: err instanceof Error ? err.message : "send failed" };
  }

  const attempts = delivery.attempts + 1;

  if (result.ok) {
    await deps.repo.updateChild("WebhookDelivery", { id: delivery.id }, {
      status: "delivered",
      attempts,
      nextAttempt: null,
      lastError: null,
    });
    return "delivered";
  }

  const lastError = result.error ?? (result.status != null ? `HTTP ${result.status}` : "delivery failed");
  if (attempts >= MAX_ATTEMPTS) {
    await deps.repo.updateChild("WebhookDelivery", { id: delivery.id }, {
      status: "dead_letter",
      attempts,
      nextAttempt: null,
      lastError,
    });
    return "dead_letter";
  }

  const backoff = BACKOFF_MS[Math.min(attempts, BACKOFF_MS.length - 1)] ?? BACKOFF_MS[BACKOFF_MS.length - 1]!;
  await deps.repo.updateChild("WebhookDelivery", { id: delivery.id }, {
    status: "retrying",
    attempts,
    nextAttempt: new Date(deps.clock.now() + backoff),
    lastError,
  });
  return "retrying";
}

/**
 * Sweep all due deliveries across every workspace once. A delivery is "due" when its status is
 * pending/retrying and `nextAttempt <= now`. Returns the number of deliveries acted on.
 */
export async function processWebhookDeliveries(deps: ProcessDeps): Promise<number> {
  const now = deps.clock.date();
  const due = await deps.repo.findManyChild<WebhookDeliveryRow>(
    "WebhookDelivery",
    { status: { in: ["pending", "retrying"] }, nextAttempt: { lte: now } },
    { orderBy: [{ nextAttempt: "asc" }, { id: "asc" }] },
  );
  let processed = 0;
  for (const d of due) {
    const ep = await deps.repo.findFirstChild<WebhookEndpointRow>("WebhookEndpoint", { id: d.endpointId });
    if (!ep) {
      await deps.repo.updateChild("WebhookDelivery", { id: d.id }, { status: "dead_letter", lastError: "endpoint deleted" });
      continue;
    }
    await attemptDelivery(d, ep, deps);
    processed += 1;
  }
  return processed;
}
