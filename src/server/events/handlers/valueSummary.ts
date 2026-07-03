/**
 * Value-summary rebuild handler (CA7). Registered against the DomainEvent outbox so that any write
 * that changes realized value — a measurement record/import, a calc conversion, or the opening of a
 * realization scenario — triggers a `recomputeValueSummary` on the affected scenario. The outbox is
 * swept by CA1's scheduler (`startOutboxDispatcher`), so this is the "recompute on write via the
 * scheduler" wiring the backlog calls for: services never recompute inline; they emit an event and
 * this handler does the roll-up exactly once per sweep.
 *
 * Resolution: measurement/conversion events carry a calcInputId or calc id; we walk
 * CalcInput/Calculation → UseCaseCard → Scenario and recompute only if that scenario is a
 * realization. Events that resolve to no realization scenario are ignored (marked dispatched, not
 * retried) so a stray measurement never wedges the outbox.
 */

import { systemContext } from "../../auth/types";
import { recomputeValueSummary } from "../../services/valueSummaryService";
import { registerDomainEventHandler } from "../outbox";
import type { DomainEventHandler, DomainEventRecord, HandlerContext } from "../types";

/** Event types that invalidate a scenario's value summary. */
const TRIGGERS = ["measurement.recorded", "calculation.converted", "realization.opened"] as const;

interface CalcInputRow {
  calculationId: string;
}
interface CalcRow {
  useCaseCardId: string | null;
}
interface CardRow {
  scenarioId: string;
}
interface ScenarioRow {
  id: string;
  kind: string;
}

/** Resolve the realization scenario an event affects, or null if it maps to none. */
async function resolveRealizationScenario(
  event: DomainEventRecord,
  ctx: HandlerContext,
): Promise<string | null> {
  const ws = event.workspaceId;
  const payload = (event.payloadJson ?? {}) as { calcInputId?: string; scenarioId?: string };

  let scenarioId: string | null = null;

  if (event.type === "realization.opened") {
    scenarioId = event.entityId;
  } else {
    // measurement.recorded → calcInputId (from payload); calculation.converted → calc id (entityId)
    let calcId: string | null = null;
    const calcInputId = payload.calcInputId;
    if (calcInputId) {
      const input = await ctx.repo.findById<CalcInputRow>("CalcInput", ws, calcInputId);
      calcId = input?.calculationId ?? null;
    } else if (event.type === "calculation.converted") {
      calcId = event.entityId;
    }
    if (calcId) {
      const calc = await ctx.repo.findById<CalcRow>("Calculation", ws, calcId);
      if (calc?.useCaseCardId) {
        const card = await ctx.repo.findById<CardRow>("UseCaseCard", ws, calc.useCaseCardId);
        scenarioId = card?.scenarioId ?? null;
      }
    }
  }

  if (!scenarioId) return null;
  const scenario = await ctx.repo.findById<ScenarioRow>("Scenario", ws, scenarioId);
  return scenario && scenario.kind === "realization" ? scenario.id : null;
}

export const valueSummaryHandler: DomainEventHandler = async (event, ctx) => {
  const scenarioId = await resolveRealizationScenario(event, ctx);
  if (!scenarioId) return; // nothing to recompute — ack the event
  await recomputeValueSummary(systemContext(event.workspaceId, "sync"), { scenarioId });
};

/**
 * Register the handler for every trigger type. Idempotent per (type, handler) — the outbox
 * registry is Set-backed, so repeated calls (and calls after `resetDomainEventHandlers`) are safe.
 */
export function registerValueSummaryHandler(): void {
  for (const type of TRIGGERS) registerDomainEventHandler(type, valueSummaryHandler);
}
