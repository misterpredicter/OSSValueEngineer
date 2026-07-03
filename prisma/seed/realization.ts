/**
 * Northwind seed — value realization cases (CA12). Two closed-won cases driven entirely through the
 * CA3/CA7 services (create → instantiate → close-won bridge → convert calc → record monthly
 * measurements → recompute value summary):
 *
 *   Case 2 (Fabrikam)  — early realization BELOW estimate: 3 months, all under the projected rate.
 *   Case 3 (Adventure) — mature realization AT/ABOVE estimate: 6 months (YYYY-MM), one dip then
 *                        recovery, plus milestones + a full value summary.
 *
 * Both use a hand-tuned tracked template ("Operational throughput") with exact arithmetic:
 *   monthly benefit (minor) = rate * unit_value(=100);  annual = monthly * 12.
 * So realizedToDate = Σ (measured_rate * 100) over the elapsed months — no float drift.
 */

import type { AuthContext } from "../../src/server/auth/types";
import { getRuntime } from "../../src/server/services/runtime";
import { createUseCase, instantiateUseCase } from "../../src/server/services/useCaseService";
import { createTemplateCalculation, convertCalculationToTracking } from "../../src/server/services/calculationService";
import { createBusinessCase } from "../../src/server/services/businessCaseService";
import { closeWon, createMilestone, completeMilestone } from "../../src/server/services/realizationService";
import { recordMeasurement } from "../../src/server/services/measurementService";
import { recomputeValueSummary } from "../../src/server/services/valueSummaryService";
import type { AstNode } from "../../src/server/formula";

const num = (value: number): AstNode => ({ kind: "num", value });
const ref = (refName: string): AstNode => ({ kind: "ref", refName });
const mul = (l: AstNode, r: AstNode): AstNode => ({ kind: "binop", op: "*", left: l, right: r });

interface CardRow { id: string }
interface CalcRow { id: string; mode: string }

export interface TrackedTemplateSeed {
  useCaseId: string;
  calcId: string;
}

/** A single reusable tracked template with clean arithmetic (rate * unit_value=100). */
export async function seedTrackedTemplate(ctx: AuthContext): Promise<TrackedTemplateSeed> {
  const uc = await createUseCase(ctx, {
    name: "Operational throughput",
    valueCategory: "cost",
    description: "Tracked efficiency metric converted to actuals on close-won.",
  });
  const calc = await createTemplateCalculation(ctx, {
    useCaseId: uc.id,
    name: "Throughput value",
    inputs: [
      { refName: "baseline_rate", displayName: "Efficiency rate", type: "Number", valueNumber: 10, highlighted: true },
      { refName: "unit_value", displayName: "Value per unit", type: "Currency", valueMinor: 100 },
    ],
    subtotals: [{ name: "Monthly value", refName: "monthly", ast: mul(ref("baseline_rate"), ref("unit_value")), isPrimary: true }],
    totals: [{ name: "Annual value", refName: "annual", ast: mul(ref("monthly"), num(12)) }],
  });
  return { useCaseId: uc.id, calcId: calc.id };
}

/** Instantiate the tracked template on a fresh case, close-won it, and convert its realization calc. */
async function openRealization(
  ctx: AuthContext,
  opts: { caseName: string; opportunityId: string; ownerUserId: string; templateUseCaseId: string },
): Promise<{ businessCaseId: string; realizationScenarioId: string; cardId: string; improvementInputId: string }> {
  const bc = await createBusinessCase(ctx, {
    name: opts.caseName,
    ownerUserId: opts.ownerUserId,
    opportunityId: opts.opportunityId,
    levelOfDetail: "HIGH",
  });
  await instantiateUseCase(ctx, { scenarioId: bc.baselineScenario.id, templateUseCaseId: opts.templateUseCaseId, order: 0 });

  const cw = await closeWon(ctx, { businessCaseId: bc.businessCase.id, baselineScenarioId: bc.baselineScenario.id });
  const realizationScenarioId = cw.realizationScenario.id;

  // Locate the realization scenario's cloned card + its projection calc, then convert it.
  const repo = getRuntime().repo;
  const cards = await repo.findMany<CardRow>("UseCaseCard", ctx.workspaceId, { scenarioId: realizationScenarioId });
  let calc: CalcRow | null = null;
  let cardId = "";
  for (const c of cards) {
    const found = await repo.findFirst<CalcRow>("Calculation", ctx.workspaceId, { useCaseCardId: c.id, name: "Throughput value" });
    if (found) {
      calc = found;
      cardId = c.id;
      break;
    }
  }
  if (!calc) throw new Error("[seed] realization tracked calc not found after close-won");

  const conv = await convertCalculationToTracking(ctx, { calculationId: calc.id });
  return { businessCaseId: bc.businessCase.id, realizationScenarioId, cardId, improvementInputId: conv.improvementInputId };
}

export interface RealizationCaseSeed {
  businessCaseId: string;
  realizationScenarioId: string;
  improvementInputId: string;
  realizedToDateMinor: number;
  estimatedToDateMinor: number;
}

/** Case 2 — Fabrikam, early realization BELOW estimate (3 months under the projected rate of 10). */
export async function seedBelowEstimateCase(
  ctx: AuthContext,
  opts: { opportunityId: string; ownerUserId: string; templateUseCaseId: string },
): Promise<RealizationCaseSeed> {
  const r = await openRealization(ctx, { caseName: "Fabrikam Rollout", ...opts });
  // Below projected 10: 7, 6, 8  →  realized = 700 + 600 + 800 = 2100 ; estimated = 3 * 1000 = 3000.
  await recordMeasurement(ctx, { calcInputId: r.improvementInputId, month: "2026-01", value: 7 });
  await recordMeasurement(ctx, { calcInputId: r.improvementInputId, month: "2026-02", value: 6 });
  await recordMeasurement(ctx, { calcInputId: r.improvementInputId, month: "2026-03", value: 8 });
  const summary = await recomputeValueSummary(ctx, { scenarioId: r.realizationScenarioId });
  return {
    businessCaseId: r.businessCaseId,
    realizationScenarioId: r.realizationScenarioId,
    improvementInputId: r.improvementInputId,
    realizedToDateMinor: summary.realizedToDateMinor,
    estimatedToDateMinor: summary.estimatedToDateMinor,
  };
}

/** Case 3 — Adventure Works, mature realization AT/ABOVE estimate (6 months, one dip then recovery). */
export async function seedMatureCase(
  ctx: AuthContext,
  opts: { opportunityId: string; ownerUserId: string; templateUseCaseId: string },
): Promise<RealizationCaseSeed> {
  const r = await openRealization(ctx, { caseName: "Adventure Works Renewal", ...opts });
  // Projected 10 → estimated 1000/mo. Dip (Feb 8) then recovery to at/above by June.
  // 9, 8, 10, 11, 12, 13 → realized = 900+800+1000+1100+1200+1300 = 6300 ; estimated = 6*1000 = 6000.
  const points: [string, number][] = [
    ["2026-01", 9],
    ["2026-02", 8],
    ["2026-03", 10],
    ["2026-04", 11],
    ["2026-05", 12],
    ["2026-06", 13],
  ];
  for (const [month, value] of points) {
    await recordMeasurement(ctx, { calcInputId: r.improvementInputId, month, value });
  }

  // Milestones: a global go-live (completed) and a use-case ramp (still open).
  const goLive = await createMilestone(ctx, {
    scenarioId: r.realizationScenarioId,
    name: "Go-live",
    scope: "global",
    startMonth: "2026-01",
    plannedEndMonth: "2026-02",
  });
  await completeMilestone(ctx, { milestoneId: goLive.id, endMonth: "2026-02" });
  await createMilestone(ctx, {
    scenarioId: r.realizationScenarioId,
    name: "Full adoption ramp",
    scope: "use_case",
    startMonth: "2026-03",
    plannedEndMonth: "2026-06",
    useCaseCardIds: [r.cardId],
  });

  const summary = await recomputeValueSummary(ctx, { scenarioId: r.realizationScenarioId });
  return {
    businessCaseId: r.businessCaseId,
    realizationScenarioId: r.realizationScenarioId,
    improvementInputId: r.improvementInputId,
    realizedToDateMinor: summary.realizedToDateMinor,
    estimatedToDateMinor: summary.estimatedToDateMinor,
  };
}
