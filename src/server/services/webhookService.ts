/**
 * webhookService (CA9) — the provisioning-lifecycle owner for webhook delivery endpoints.
 *
 * A webhook endpoint is the HMAC-signed sink to which every business-data DomainEvent is fanned
 * out (see `src/server/events/handlers/webhook.ts`), so registering or removing one is a
 * security-relevant mutation. It MUST run the full kernel pipeline
 * (authorize → validate → mutate(tx) → emit DomainEvent → write AuditEvent), exactly like
 * `registerByom` — otherwise the lifecycle of a data-exfiltration channel leaves no audit or
 * event record. Delivery/HMAC/retry logic stays in the events handler; only the CRUD provisioning
 * lives here so the "services are the only writer" boundary holds.
 */

import { z } from "zod";
import { runMutation } from "./kernel";
import { can, type AuthContext } from "../auth/types";
import { ForbiddenError, NotFoundError } from "./errors";
import { getRuntime } from "./runtime";
import type { WebhookEndpointRow } from "../events/handlers/webhook";

const createSchema = z.object({
  url: z.string().regex(/^https:\/\//, "webhook url must be https"),
  secret: z.string().min(8, "webhook secret too short"),
  eventTypes: z.string().optional(),
});

const deleteSchema = z.object({ id: z.string().min(1) });

/**
 * Register a webhook endpoint (admin-only). `secret` holds the HMAC signing secret; it is stored
 * as `secretRef` and NEVER placed in the emitted DomainEvent payload (which itself fans out to
 * subscribed endpoints). `eventTypes` is a space/comma list or `*`.
 */
export async function createWebhookEndpoint(
  ctx: AuthContext,
  args: { url: string; secret: string; eventTypes: string },
): Promise<WebhookEndpointRow> {
  const rt = getRuntime();
  const id = rt.idGen.next();
  const out = await runMutation<z.infer<typeof createSchema>, WebhookEndpointRow>({
    ctx,
    permission: "admin",
    object: null,
    action: "webhook.created",
    auditObjectType: "WebhookEndpoint",
    schema: createSchema,
    rawArgs: args,
    mutate: async (tx, a) => {
      const eventTypes = a.eventTypes || "*";
      const row = await tx.create<WebhookEndpointRow>("WebhookEndpoint", ctx.workspaceId, {
        id,
        url: a.url,
        secretRef: a.secret,
        eventTypes,
        active: true,
      });
      return {
        result: row,
        objectId: id,
        // Payload carries only non-sensitive references (never the secret).
        events: [
          { type: "webhook.created", entityType: "WebhookEndpoint", entityId: id, payload: { url: a.url, eventTypes } },
        ],
        afterRef: `WebhookEndpoint:${id}`,
      };
    },
  });
  return out as WebhookEndpointRow;
}

/** List webhook endpoints (admin-only). Strips `secretRef` from the returned rows. (Read path.) */
export async function listWebhookEndpoints(
  ctx: AuthContext,
): Promise<Array<Omit<WebhookEndpointRow, "secretRef">>> {
  if (!can(ctx, "admin", null)) throw new ForbiddenError("admin", "WebhookEndpoint");
  const rows = await getRuntime().repo.findMany<WebhookEndpointRow>("WebhookEndpoint", ctx.workspaceId, {}, {});
  return rows.map(({ secretRef: _s, ...rest }) => rest);
}

/** Delete a webhook endpoint (admin-only). Atomic through the kernel: audited + emits an event. */
export async function deleteWebhookEndpoint(ctx: AuthContext, id: string): Promise<void> {
  await runMutation<z.infer<typeof deleteSchema>, void>({
    ctx,
    permission: "admin",
    object: null,
    action: "webhook.deleted",
    auditObjectType: "WebhookEndpoint",
    schema: deleteSchema,
    rawArgs: { id },
    mutate: async (tx, a) => {
      // Existence check runs AFTER authorize (inside the tx) so it never acts as an oracle for
      // an unauthorized caller.
      const existing = await tx.findById<WebhookEndpointRow>("WebhookEndpoint", ctx.workspaceId, a.id);
      if (!existing) throw new NotFoundError("WebhookEndpoint", a.id);
      await tx.deleteById("WebhookEndpoint", ctx.workspaceId, a.id);
      return {
        result: undefined,
        objectId: a.id,
        events: [
          { type: "webhook.deleted", entityType: "WebhookEndpoint", entityId: a.id, payload: { url: existing.url } },
        ],
        beforeRef: `WebhookEndpoint:${a.id}`,
      };
    },
  });
}
