/**
 * BusinessCaseSummary rebuild handler (CA8). Registered with CA2's outbox registry, it listens
 * for the domain events that can change a business case's projected economics and rebuilds that
 * one case's summary read-model row via `analyticsService.rebuildBusinessCaseSummary`.
 *
 * The summary is a PROJECTION: it is only ever written here (through the service), never hand-set
 * on a mutation path. Each handled event is resolved to its owning `businessCaseId`, then the row
 * is recomputed from scratch — so the projection is self-healing and order-independent.
 *
 * CA9 registers webhook delivery on the same registry; both are additive and idempotent.
 */

import { registerDomainEventHandler } from "../outbox";
import type { DomainEventHandler, DomainEventRecord, HandlerContext } from "../types";
import { rebuildBusinessCaseSummary } from "../../services/analyticsService";

/** Event types that require rebuilding the affected case's summary. */
const SUMMARY_EVENT_TYPES = [
  "business_case.created",
  "business_case.lifecycle_changed",
  "business_case.transition",
  "business_case.updated",
  "scenario.created",
  "scenario.updated",
  "card.instantiated",
  "card.updated",
  "card.input_edited",
  "calculation.created",
  "calculation.converted",
  "investment.set",
  "measurement.recorded",
  "value_summary.recomputed",
] as const;

interface ScenarioLookup {
  businessCaseId: string;
}
interface CardLookup {
  scenarioId: string;
}
interface CalcLookup {
  useCaseCardId: string | null;
}
interface CalcInputLookup {
  calculationId: string;
}

/**
 * Resolve the `businessCaseId` an event ultimately concerns. Chains through the domain graph for
 * events whose entity is downstream of a case (scenario → case, measurement → input → calc → card
 * → scenario → case). Returns null when the entity cannot be tied back to a live case.
 */
async function resolveBusinessCaseId(
  event: DomainEventRecord,
  ctx: HandlerContext,
): Promise<string | null> {
  const { repo } = ctx;
  const ws = event.workspaceId;
  const payload = (event.payloadJson ?? {}) as Record<string, unknown>;

  const scenarioToCase = async (scenarioId: string): Promise<string | null> => {
    const s = await repo.findById<ScenarioLookup>("Scenario", ws, scenarioId);
    return s?.businessCaseId ?? null;
  };
  const calcInputToCase = async (calcInputId: string): Promise<string | null> => {
    const inp = await repo.findById<CalcInputLookup>("CalcInput", ws, calcInputId);
    if (!inp) return null;
    const calc = await repo.findById<CalcLookup>("Calculation", ws, inp.calculationId);
    if (!calc?.useCaseCardId) return null;
    const card = await repo.findById<CardLookup>("UseCaseCard", ws, calc.useCaseCardId);
    if (!card) return null;
    return scenarioToCase(card.scenarioId);
  };

  switch (event.entityType) {
    case "BusinessCase":
      return event.entityId;
    case "Scenario":
      return scenarioToCase(event.entityId);
    case "UseCaseCard": {
      const card = await repo.findById<CardLookup>("UseCaseCard", ws, event.entityId);
      return card ? scenarioToCase(card.scenarioId) : null;
    }
    case "Calculation": {
      const calc = await repo.findById<CalcLookup>("Calculation", ws, event.entityId);
      if (!calc?.useCaseCardId) return null;
      const card = await repo.findById<CardLookup>("UseCaseCard", ws, calc.useCaseCardId);
      return card ? scenarioToCase(card.scenarioId) : null;
    }
    case "Investment": {
      const scenarioId = typeof payload.scenarioId === "string" ? payload.scenarioId : null;
      return scenarioId ? scenarioToCase(scenarioId) : null;
    }
    case "Measurement": {
      const calcInputId = typeof payload.calcInputId === "string" ? payload.calcInputId : null;
      return calcInputId ? calcInputToCase(calcInputId) : null;
    }
    case "ValueSummary": {
      const scenarioId = typeof payload.scenarioId === "string" ? payload.scenarioId : null;
      return scenarioId ? scenarioToCase(scenarioId) : null;
    }
    default:
      // Fall back to a scenarioId in the payload if the entity type is unrecognized.
      if (typeof payload.businessCaseId === "string") return payload.businessCaseId;
      if (typeof payload.scenarioId === "string") return scenarioToCase(payload.scenarioId);
      return null;
  }
}

/** The handler: resolve the affected case, then rebuild its summary row. */
export const summaryHandler: DomainEventHandler = async (event, ctx) => {
  const businessCaseId = await resolveBusinessCaseId(event, ctx);
  if (!businessCaseId) return;
  await rebuildBusinessCaseSummary(ctx.repo, event.workspaceId, businessCaseId, {
    clock: ctx.clock,
    idGen: ctx.idGen,
  });
};

/**
 * Register the summary rebuild handler for every event type that affects a case's economics.
 * Idempotent per (type, handler); returns an unregister function that removes all registrations
 * (used for test isolation). CA9 calls this once at boot alongside its own registrations.
 */
export function registerSummaryHandler(): () => void {
  const unregisters = SUMMARY_EVENT_TYPES.map((t) => registerDomainEventHandler(t, summaryHandler));
  return () => unregisters.forEach((u) => u());
}
