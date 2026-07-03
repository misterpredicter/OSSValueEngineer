/**
 * App bootstrap (wave-2 integration seam). Registers the DomainEvent handlers that the module
 * workstreams defined but only wired inside their own tests, and starts the background loops:
 *
 *   - CA8 summary rebuild        (registerSummaryHandler)
 *   - CA7 value-summary recompute (registerValueSummaryHandler)
 *   - CA9 webhook fan-out         (registerWebhookFanout) + delivery processor
 *   - the outbox dispatcher sweep (startOutboxDispatcher)
 *   - the integration sync scheduler (CA10)
 *
 * Invoked once per server process from `src/instrumentation.ts`. Idempotent: a module-global
 * guard makes repeated calls (Next dev HMR, multiple route entries) no-ops.
 */

import { createScheduler, type Scheduler } from "./jobs/scheduler";
import { getRuntime } from "./services/runtime";
import { startOutboxDispatcher } from "./events/outbox";
import { registerSummaryHandler } from "./events/handlers/summary";
import { registerValueSummaryHandler } from "./events/handlers/valueSummary";
import {
  registerWebhookFanout,
  processWebhookDeliveries,
  type WebhookSender,
} from "./events/handlers/webhook";
import { startIntegrationScheduler } from "./integrations";
import { safeFetch } from "./net/safeFetch";

/** Default outbound webhook sender: POST via the SSRF-guarded transport. Never throws. */
const webhookSender: WebhookSender = async ({ url, body, headers }) => {
  try {
    const res = await safeFetch(url, { method: "POST", body, headers });
    return { ok: res.status >= 200 && res.status < 300, status: res.status };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
};

let started = false;
let scheduler: Scheduler | null = null;

export function getAppScheduler(): Scheduler {
  if (!scheduler) scheduler = createScheduler();
  return scheduler;
}

/** Register handlers + start background loops exactly once per process. */
export function bootstrapApp(): void {
  if (started) return;
  started = true;

  const rt = getRuntime();
  const sched = getAppScheduler();
  const deps = { clock: rt.clock, idGen: rt.idGen };

  // DomainEvent handlers (module-global registry; idempotent per (type, handler)).
  registerSummaryHandler();
  registerValueSummaryHandler();
  registerWebhookFanout();

  // Background sweeps.
  startOutboxDispatcher(sched, rt.repo, {
    ...deps,
    onError: (event, err) =>
      console.error(`[outbox] handler failed for ${event.type}#${event.id}:`, err),
  });

  sched.setIntervalJob("webhook-deliveries", 2000, async () => {
    await processWebhookDeliveries({
      repo: rt.repo,
      clock: rt.clock,
      idGen: rt.idGen,
      sender: webhookSender,
    });
  });

  // Integration sync (mock connectors); guarded so a missing/errored connector never crashes boot.
  void startIntegrationScheduler(sched, rt.repo).catch((err) =>
    console.error("[bootstrap] integration sync scheduler not started:", err),
  );

  console.info("[bootstrap] domain-event handlers registered; background loops started");
}
