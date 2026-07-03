/**
 * Scheduled integration sync (CA10) — wires CRM pulls onto CA1's in-process scheduler at each
 * integration's `cadenceSeconds`. Each scheduled run executes under a per-workspace system context
 * (`via: 'sync'`), re-asserting the tenant on every fire (blueprint R14 — jobs carry + re-assert
 * `workspaceId`). Warehouse ingest is scenario-targeted and is triggered per mapping rather than on
 * a blanket cadence, so it is not auto-scheduled here.
 *
 * The scheduler is abstract (CA1); swapping to a durable queue for multi-instance Postgres needs no
 * change to callers. External BYOM/webhook calls are unaffected — they remain disabled by default.
 */

import type { Scheduler } from "../jobs/scheduler";
import type { TenantRepo } from "../db/tenantRepo";
import { systemContext } from "../auth/types";
import { runCrmPull } from "../services/integrationService";

interface IntegrationRow {
  id: string;
  workspaceId: string;
  kind: string;
  cadenceSeconds: number;
}

/**
 * Start recurring CRM pulls for every connected CRM integration across all workspaces. Returns a
 * cancel function that clears every registered interval. Call once at app boot.
 */
export async function startIntegrationScheduler(scheduler: Scheduler, repo: TenantRepo): Promise<() => void> {
  // Cross-workspace scan (repo child read — no workspace filter) to enumerate integrations.
  const integrations = await repo.findManyChild<IntegrationRow>("Integration", { kind: "crm" });
  const cancels: Array<() => void> = [];
  for (const integ of integrations) {
    const cancel = scheduleCrmPull(scheduler, integ.workspaceId, integ.id, integ.cadenceSeconds);
    cancels.push(cancel);
  }
  return () => cancels.forEach((c) => c());
}

/** Schedule a single CRM integration's pull at `cadenceSeconds`. Exposed for targeted wiring/tests. */
export function scheduleCrmPull(scheduler: Scheduler, workspaceId: string, integrationId: string, cadenceSeconds: number): () => void {
  const everyMs = Math.max(1, cadenceSeconds) * 1000;
  return scheduler.setIntervalJob(`crm-pull:${workspaceId}:${integrationId}`, everyMs, async () => {
    const ctx = systemContext(workspaceId, "sync");
    await runCrmPull(ctx, integrationId);
  });
}
