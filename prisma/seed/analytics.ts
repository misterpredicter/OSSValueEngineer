/**
 * Northwind seed — analytics read-model rebuild (CA12). After the domain graph is written, drain
 * the DomainEvent outbox so CA8's summary handler rebuilds one `BusinessCaseSummary` row per case
 * (the ONLY writer of that read model). The default analytics view (`DEFAULT_ANALYTICS_VIEW`,
 * defined in code) binds its tiles to these rows, so once they exist the analytics screen is
 * non-empty offline.
 *
 * Deterministic: the outbox is drained with the injected clock/idGen; the summary row's economics
 * are a pure function of the seeded domain rows.
 */

import type { TenantRepo } from "../../src/server/db/tenantRepo";
import { getRuntime } from "../../src/server/services/runtime";
import { dispatchWorkspace, resetDomainEventHandlers } from "../../src/server/events";
import { registerSummaryHandler } from "../../src/server/events/handlers/summary";
import { registerValueSummaryHandler } from "../../src/server/events/handlers/valueSummary";
import { rebuildBusinessCaseSummary } from "../../src/server/services/analyticsService";

export interface AnalyticsRebuildResult {
  dispatched: number;
  summaryRows: number;
}

/**
 * Register the read-model handlers and drain the workspace outbox, then belt-and-suspenders rebuild
 * each case's summary directly (so the read model is populated even if an event was already marked
 * dispatched). Returns counts for the seed report.
 */
export async function rebuildAnalytics(workspaceId: string): Promise<AnalyticsRebuildResult> {
  const rt = getRuntime();
  const repo: TenantRepo = rt.repo;
  const deps = { clock: rt.clock, idGen: rt.idGen };

  // Direct rebuild per case FIRST, in a fixed case-id order, so each BusinessCaseSummary row's id
  // (assigned from the seeded idGen on create) is deterministic. Draining the outbox instead would
  // assign those ids in wall-clock event order — nondeterministic across runs.
  const cases = await repo.findMany<{ id: string }>("BusinessCase", workspaceId, {}, { orderBy: { id: "asc" } });
  for (const c of cases) {
    await rebuildBusinessCaseSummary(repo, workspaceId, c.id, deps);
  }

  // Now drain the outbox to mark events dispatched. The handlers only UPDATE the rows created above
  // (no new ids), so this cannot perturb determinism; it just leaves a clean, swept outbox.
  resetDomainEventHandlers();
  registerSummaryHandler();
  registerValueSummaryHandler();
  const dispatched = await dispatchWorkspace(repo, workspaceId, deps);

  const summaryRows = await repo.count("BusinessCaseSummary", workspaceId, {});
  return { dispatched, summaryRows };
}
