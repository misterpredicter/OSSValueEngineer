/**
 * CA7 acceptance tests (backlog §CA7): carry-forward fill + live recalc, conversion one-way
 * (second attempt rejected), realizedToDate matches a hand-computed minor-unit figure, the
 * realized-vs-estimated overlay series, per-use-case breakdown, milestone grouping, and the
 * DomainEvent-driven recompute path.
 *
 * Integration tests against the sandbox SQLite DB (DATABASE_URL=file:./tmp-ca7.db). Each test
 * starts from a clean DB.
 */

import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/server/db/client";
import { buildFixture, resetDatabase } from "./fixtures/builder";
import { getRuntime } from "@/server/services/runtime";
import { createUseCase, instantiateUseCase } from "@/server/services/useCaseService";
import { createTemplateCalculation, convertCalculationToTracking } from "@/server/services/calculationService";
import { createBusinessCase } from "@/server/services/businessCaseService";
import { closeWon, createMilestone, completeMilestone, listMilestones, getRealizationView, getPortfolioSummary } from "@/server/services/realizationService";
import type { CreateCalculationArgs } from "@/server/services/calculationService";
import { recordMeasurement, recordMeasurementsBulk, parseMeasurementCsv } from "@/server/services/measurementService";
import { recomputeValueSummary, getValueSummary } from "@/server/services/valueSummaryService";
import { registerValueSummaryHandler } from "@/server/events/handlers/valueSummary";
import { dispatchWorkspace, resetDomainEventHandlers } from "@/server/events";
import { InvariantError } from "@/server/services/errors";
import type { AstNode } from "@/server/services/astShape";
import type { AuthContext } from "@/server/auth/types";

const num = (value: number): AstNode => ({ kind: "num", value });
const ref = (refName: string): AstNode => ({ kind: "ref", refName });
const mul = (l: AstNode, r: AstNode): AstNode => ({ kind: "binop", op: "*", left: l, right: r });

/**
 * Build a realization scenario with ONE tracked calc from an arbitrary calc spec. Generalizes
 * `buildTrackedRealization` so the spine regression tests (B1/B2/B3) can shape the totals,
 * subtotals, and driver type freely. Returns the converted fixture (improvement input + card).
 */
async function buildTracking(
  seed: string,
  spec: { inputs: CreateCalculationArgs["inputs"]; subtotals: CreateCalculationArgs["subtotals"]; totals: CreateCalculationArgs["totals"]; driverRef?: string },
): Promise<TrackedFixture> {
  const f = await buildFixture({ seed });
  const ctx = f.ctx;
  const uc = await createUseCase(ctx, { name: "Tracked metric", valueCategory: "cost" });
  await createTemplateCalculation(ctx, { useCaseId: uc.id, name: "Tracked", inputs: spec.inputs, subtotals: spec.subtotals, totals: spec.totals });
  const bc = await createBusinessCase(ctx, { name: "Rollout", ownerUserId: f.userId });
  await instantiateUseCase(ctx, { scenarioId: bc.baselineScenario.id, templateUseCaseId: uc.id, order: 0 });
  const cw = await closeWon(ctx, { businessCaseId: bc.businessCase.id, baselineScenarioId: bc.baselineScenario.id });
  const realizationScenarioId = cw.realizationScenario.id;

  const repo = getRuntime().repo;
  const realCards = await repo.findMany<CardRow>("UseCaseCard", ctx.workspaceId, { scenarioId: realizationScenarioId });
  let realCalc: CalcRow | null = null;
  let cardId = "";
  for (const c of realCards) {
    const rc = await repo.findFirst<CalcRow>("Calculation", ctx.workspaceId, { useCaseCardId: c.id, name: "Tracked" });
    if (rc) {
      realCalc = rc;
      cardId = c.id;
      break;
    }
  }
  if (!realCalc) throw new Error("realization tracked calc not found");
  const conv = await convertCalculationToTracking(ctx, { calculationId: realCalc.id, improvementInputRefName: spec.driverRef });
  return { ctx, realizationScenarioId, improvementInputId: conv.improvementInputId, cardId };
}

interface CardRow { id: string }
interface CalcRow { id: string; mode: string }
interface InputRow { id: string; refName: string; category: string | null; valueMode: string; locked: boolean; valueNumber: number | null; projectionSnapshotJson: unknown }

/** Extra realization-only models the builder's reset does not clear. */
async function clearRealizationRows(): Promise<void> {
  for (const key of ["measurement", "milestoneUseCase", "milestone", "valueSummary"] as const) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await (prisma as any)[key].deleteMany({});
  }
}

interface TrackedFixture {
  ctx: AuthContext;
  realizationScenarioId: string;
  improvementInputId: string;
  cardId: string;
}

/**
 * Build a realization scenario with ONE tracked calc, hand-tuned for exact arithmetic:
 *   monthly benefit (minor) = rate * unit_value(=100);  annual = monthly * 12.
 * Driver = baseline_rate (projected 10). Conversion makes `baseline_rate_actual` the tracked metric.
 */
async function buildTrackedRealization(seed: string): Promise<TrackedFixture> {
  const f = await buildFixture({ seed });
  const ctx = f.ctx;

  const uc = await createUseCase(ctx, { name: "Tracked metric", valueCategory: "cost" });
  const calc = await createTemplateCalculation(ctx, {
    useCaseId: uc.id,
    name: "Tracked",
    inputs: [
      { refName: "baseline_rate", displayName: "Rate", type: "Number", valueNumber: 10, highlighted: true },
      { refName: "unit_value", displayName: "Unit value", type: "Currency", valueMinor: 100 },
    ],
    subtotals: [{ name: "Monthly", refName: "monthly", ast: mul(ref("baseline_rate"), ref("unit_value")), isPrimary: true }],
    totals: [{ name: "Annual", refName: "annual", ast: mul(ref("monthly"), num(12)) }],
  });
  void calc;

  const bc = await createBusinessCase(ctx, { name: "Fabrikam Rollout", ownerUserId: f.userId });
  await instantiateUseCase(ctx, { scenarioId: bc.baselineScenario.id, templateUseCaseId: uc.id, order: 0 });

  const cw = await closeWon(ctx, { businessCaseId: bc.businessCase.id, baselineScenarioId: bc.baselineScenario.id });
  const realizationScenarioId = cw.realizationScenario.id;

  const repo = getRuntime().repo;
  const realCards = await repo.findMany<CardRow>("UseCaseCard", ctx.workspaceId, { scenarioId: realizationScenarioId });
  // the tracked card is the one whose calc has our refs; pick the one matching the "Tracked metric" name via card list
  let realCalc: CalcRow | null = null;
  let cardId = "";
  for (const c of realCards) {
    const rc = await repo.findFirst<CalcRow>("Calculation", ctx.workspaceId, { useCaseCardId: c.id, name: "Tracked" });
    if (rc) {
      realCalc = rc;
      cardId = c.id;
      break;
    }
  }
  if (!realCalc) throw new Error("realization tracked calc not found");

  const conv = await convertCalculationToTracking(ctx, { calculationId: realCalc.id });
  return { ctx, realizationScenarioId, improvementInputId: conv.improvementInputId, cardId };
}

beforeEach(async () => {
  resetDomainEventHandlers();
  await resetDatabase();
  await clearRealizationRows();
});

describe("estimate → actual conversion", () => {
  it("creates an ImprovementMetric, locks the baseline, and is one-way", async () => {
    const t = await buildTrackedRealization("conv");
    const repo = getRuntime().repo;
    const calc = await repo.findFirst<CalcRow>("Calculation", t.ctx.workspaceId, { useCaseCardId: t.cardId, name: "Tracked" });
    const inputs = await repo.findMany<InputRow>("CalcInput", t.ctx.workspaceId, { calculationId: calc!.id });

    const improvement = inputs.find((i) => i.category === "ImprovementMetric");
    const baseline = inputs.find((i) => i.locked);
    expect(improvement).toBeTruthy();
    expect(improvement!.valueMode).toBe("timeseries");
    expect(baseline).toBeTruthy();
    expect(baseline!.valueNumber).toBe(10); // baseline kept constant
    expect((baseline!.projectionSnapshotJson as { projectedValueNumber: number }).projectedValueNumber).toBe(10);

    // second conversion rejected (surface the rejection)
    await expect(convertCalculationToTracking(t.ctx, { calculationId: calc!.id })).rejects.toBeInstanceOf(InvariantError);
  });
});

describe("carry-forward + realized-to-date", () => {
  it("fills gaps by carry-forward and matches a hand-computed figure (minor units)", async () => {
    const t = await buildTrackedRealization("cf");
    // Jan 8 (below), Mar 12 (at); Feb has no measurement → carries Jan's 8.
    await recordMeasurement(t.ctx, { calcInputId: t.improvementInputId, month: "2026-01", value: 8 });
    await recordMeasurement(t.ctx, { calcInputId: t.improvementInputId, month: "2026-03", value: 12 });

    const summary = await recomputeValueSummary(t.ctx, { scenarioId: t.realizationScenarioId });
    // realized = 800 + 800(carried) + 1200 = 2800 ; estimated = 3 * 1000 = 3000
    expect(summary.realizedToDateMinor).toBe(2800);
    expect(summary.estimatedToDateMinor).toBe(3000);

    const over = summary.overTimeJson;
    expect(over.map((o) => o.month)).toEqual(["2026-01", "2026-02", "2026-03"]);
    expect(over.map((o) => o.realizedMinor)).toEqual([800, 800, 1200]);
    expect(over.map((o) => o.cumulativeRealizedMinor)).toEqual([800, 1600, 2800]);
    expect(over.map((o) => o.estimatedMinor)).toEqual([1000, 1000, 1000]);
    expect(over.map((o) => o.cumulativeEstimatedMinor)).toEqual([1000, 2000, 3000]);
  });

  it("live-recalculates when a gap month is later measured", async () => {
    const t = await buildTrackedRealization("recalc");
    await recordMeasurement(t.ctx, { calcInputId: t.improvementInputId, month: "2026-01", value: 8 });
    await recordMeasurement(t.ctx, { calcInputId: t.improvementInputId, month: "2026-03", value: 12 });
    let summary = await recomputeValueSummary(t.ctx, { scenarioId: t.realizationScenarioId });
    expect(summary.realizedToDateMinor).toBe(2800);

    // now measure Feb directly at 20 → 800 + 2000 + 1200 = 4000
    await recordMeasurement(t.ctx, { calcInputId: t.improvementInputId, month: "2026-02", value: 20 });
    summary = await recomputeValueSummary(t.ctx, { scenarioId: t.realizationScenarioId });
    expect(summary.realizedToDateMinor).toBe(4000);
    expect(summary.overTimeJson.map((o) => o.realizedMinor)).toEqual([800, 2000, 1200]);
  });
});

describe("per-use-case breakdown + overlay", () => {
  it("splits realized/estimated by card", async () => {
    const t = await buildTrackedRealization("breakdown");
    await recordMeasurement(t.ctx, { calcInputId: t.improvementInputId, month: "2026-01", value: 8 });
    await recordMeasurement(t.ctx, { calcInputId: t.improvementInputId, month: "2026-03", value: 12 });
    const summary = await recomputeValueSummary(t.ctx, { scenarioId: t.realizationScenarioId });
    expect(summary.perUseCaseJson).toHaveLength(1);
    const entry = summary.perUseCaseJson[0]!;
    expect(entry.cardId).toBe(t.cardId);
    expect(entry.realizedMinor).toBe(2800);
    expect(entry.estimatedMinor).toBe(3000);
    expect(entry.valueCategory).toBe("cost");
  });
});

describe("CSV import", () => {
  it("parses a CSV body and bulk-imports measurements with source=csv", async () => {
    const t = await buildTrackedRealization("csv");
    const csv = `calcInputId,month,value\n${t.improvementInputId},2026-01,8\n${t.improvementInputId},2026-02,9\n${t.improvementInputId},2026-03,12`;
    const rows = parseMeasurementCsv(csv);
    expect(rows).toHaveLength(3);
    const res = await recordMeasurementsBulk(t.ctx, { rows });
    expect(res.applied).toBe(3);
    expect(res.rows.every((r) => r.source === "csv")).toBe(true);

    const summary = await recomputeValueSummary(t.ctx, { scenarioId: t.realizationScenarioId });
    // 800 + 900 + 1200 = 2900
    expect(summary.realizedToDateMinor).toBe(2900);
  });
});

describe("milestones", () => {
  it("groups global-then-use-case and toggles complete with a planned/actual month", async () => {
    const t = await buildTrackedRealization("ms");
    const g = await createMilestone(t.ctx, {
      scenarioId: t.realizationScenarioId,
      name: "Go-live",
      scope: "global",
      startMonth: "2026-01",
      plannedEndMonth: "2026-02",
    });
    await createMilestone(t.ctx, {
      scenarioId: t.realizationScenarioId,
      name: "Card ramp",
      scope: "use_case",
      startMonth: "2026-02",
      plannedEndMonth: "2026-04",
      useCaseCardIds: [t.cardId],
    });

    const grouped = await listMilestones(t.ctx, t.realizationScenarioId);
    expect(grouped.global.map((m) => m.name)).toEqual(["Go-live"]);
    expect(grouped.useCase.map((m) => m.name)).toEqual(["Card ramp"]);
    expect(grouped.useCase[0]!.useCaseCardIds).toEqual([t.cardId]);
    expect(grouped.global[0]!.endMonth).toBeNull(); // planned, not yet complete

    const done = await completeMilestone(t.ctx, { milestoneId: g.id, endMonth: "2026-03" });
    expect(done.endMonth).toBe("2026-03");
    const reopened = await completeMilestone(t.ctx, { milestoneId: g.id, endMonth: null });
    expect(reopened.endMonth).toBeNull();
  });
});

describe("DomainEvent-driven recompute", () => {
  it("recomputes the value summary when a measurement event is dispatched", async () => {
    registerValueSummaryHandler();
    const t = await buildTrackedRealization("event");
    await recordMeasurement(t.ctx, { calcInputId: t.improvementInputId, month: "2026-01", value: 8 });
    await recordMeasurement(t.ctx, { calcInputId: t.improvementInputId, month: "2026-03", value: 12 });

    const rt = getRuntime();
    await dispatchWorkspace(rt.repo, t.ctx.workspaceId, { clock: rt.clock, idGen: rt.idGen });

    const summary = await getValueSummary(t.ctx, t.realizationScenarioId);
    expect(summary).toBeTruthy();
    expect(summary!.realizedToDateMinor).toBe(2800);
  });
});

// ── review-report spine regressions (B1/B2/B3) ───────────────────────
describe("B1 — realization spine sums only shownOnCard totals", () => {
  it("rolls up the shown card total, not a hidden intermediate total", async () => {
    // A tracking calc with a hidden intermediate total (gross) + a shown card total (net).
    const t = await buildTracking("b1", {
      inputs: [
        { refName: "baseline_rate", displayName: "Rate", type: "Number", valueNumber: 10, highlighted: true },
        { refName: "unit_value", displayName: "Unit value", type: "Currency", valueMinor: 100 },
      ],
      subtotals: [{ name: "Monthly", refName: "monthly", ast: mul(ref("baseline_rate"), ref("unit_value")), isPrimary: true }],
      totals: [
        { name: "Gross (hidden)", refName: "gross", ast: mul(ref("monthly"), num(12)), shownOnCard: false },
        { name: "Net (card)", refName: "net", ast: mul(ref("monthly"), num(6)), shownOnCard: true },
      ],
    });
    await recordMeasurement(t.ctx, { calcInputId: t.improvementInputId, month: "2026-01", value: 10 });
    const summary = await recomputeValueSummary(t.ctx, { scenarioId: t.realizationScenarioId });
    // shown net = monthly(1000)*6 = 6000 annual → 500/mo. NOT gross+net (18000/12 = 1500).
    expect(summary.realizedToDateMinor).toBe(500);
    expect(summary.estimatedToDateMinor).toBe(500);
  });
});

describe("B2 — Currency driver actuals normalized to minor units", () => {
  it("stores a Currency actual in minor units so an on-target deal reads 100% attainment", async () => {
    const t = await buildTracking("b2", {
      inputs: [
        { refName: "revenue_per_deal", displayName: "Revenue per deal", type: "Currency", valueMinor: 500000, highlighted: true },
        { refName: "deals", displayName: "Deals", type: "Number", valueNumber: 1 },
      ],
      subtotals: [{ name: "Monthly", refName: "monthly", ast: mul(ref("revenue_per_deal"), ref("deals")), isPrimary: true }],
      totals: [{ name: "Annual", refName: "annual", ast: mul(ref("monthly"), num(12)) }],
    });
    // user enters the on-target actual in MAJOR units ($5,000)
    await recordMeasurement(t.ctx, { calcInputId: t.improvementInputId, month: "2026-01", value: 5000 });
    const summary = await recomputeValueSummary(t.ctx, { scenarioId: t.realizationScenarioId });
    // baseline projected 500000 minor → monthly 500000 → annual 6,000,000 → 500000/mo.
    expect(summary.estimatedToDateMinor).toBe(500000);
    expect(summary.realizedToDateMinor).toBe(500000); // pre-fix: 5000 (100x wrong)

    const portfolio = await getPortfolioSummary(t.ctx);
    const row = portfolio.rows.find((r) => r.scenarioId === t.realizationScenarioId)!;
    expect(row.attainmentPct).toBe(100); // pre-fix: ~1%
  });
});

describe("B3 — conversion repoints every subtotal AND total, not just the primary", () => {
  it("a Total that reads the driver directly reflects actuals, not the frozen baseline", async () => {
    const t = await buildTracking("b3", {
      inputs: [
        { refName: "hours_saved", displayName: "Hours saved", type: "Number", valueNumber: 10, highlighted: true },
        { refName: "rate", displayName: "Rate", type: "Number", valueNumber: 120 },
      ],
      // primary subtotal deliberately does NOT reference the driver
      subtotals: [{ name: "Filler", refName: "filler", ast: mul(ref("rate"), num(1)), isPrimary: true }],
      // the shown total reads the driver directly (an annual figure)
      totals: [{ name: "Annual", refName: "annual", ast: mul(ref("hours_saved"), ref("rate")) }],
    });
    await recordMeasurement(t.ctx, { calcInputId: t.improvementInputId, month: "2026-01", value: 20 });
    const summary = await recomputeValueSummary(t.ctx, { scenarioId: t.realizationScenarioId });
    // actual 20 → annual 20*120 = 2400 → 200/mo. estimated frozen 10 → 1200 → 100/mo.
    expect(summary.estimatedToDateMinor).toBe(100);
    expect(summary.realizedToDateMinor).toBe(200); // pre-fix: 100 (Total never saw the actual)
  });
});

describe("realization view read", () => {
  it("aggregates cards, tracked metrics, summary and milestones", async () => {
    const t = await buildTrackedRealization("view");
    await recordMeasurement(t.ctx, { calcInputId: t.improvementInputId, month: "2026-01", value: 8 });
    const view = await getRealizationView(t.ctx, t.realizationScenarioId);
    expect(view.scenario.kind).toBe("realization");
    const tracked = view.cards.find((c) => c.converted);
    expect(tracked).toBeTruthy();
    expect(tracked!.metrics[0]!.calcInputId).toBe(t.improvementInputId);
    expect(tracked!.metrics[0]!.measurements).toHaveLength(1);
  });
});
