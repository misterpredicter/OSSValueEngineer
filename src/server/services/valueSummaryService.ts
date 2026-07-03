/**
 * valueSummaryService (CA7) — the REAL value-realization roll-up. Replaces CA3's naive skeleton.
 *
 * `recomputeValueSummary(scenarioId)` walks every converted (tracking) calculation on a
 * realization scenario and, using CA4's evaluator + carry-forward, computes — all in minor units:
 *   - `realizedToDateMinor`   Σ over elapsed months of (measured improvement → tracking Total)/12
 *   - `estimatedToDateMinor`  the same series but with the FROZEN projected baseline value, so the
 *                             overlay answers "how are we doing vs. what we promised, to date?"
 *   - `perUseCaseJson`        realized + estimated per card (the breakdown the chart splits by)
 *   - `overTimeJson`          per-month realized/estimated + cumulative (the benefit-over-time series)
 *
 * Carry-forward: a measurement at 2026-01 applies to 02, 03… until a later month overrides it
 * (CA4 `resolveCarryForward`). Realized rounds ONCE at the end (no per-month drift), matching
 * `valuation.realizedToDateMinor` exactly for a single-calc scenario.
 *
 * The recompute is a normal kernel mutation (authorize → validate → mutate → emit → audit) so it
 * is auditable and tenant-safe; it is triggered on measurement / conversion writes by the
 * DomainEvent handler in `events/handlers/valueSummary.ts` (swept by CA1's scheduler via the outbox).
 */

import { z } from "zod";
import { runMutation } from "./kernel";
import { can, type AuthContext } from "../auth/types";
import { ForbiddenError } from "./errors";
import { getRuntime } from "./runtime";
import type { TenantRepo } from "../db/tenantRepo";
import type { AstNode } from "./astShape";
import { evaluateCalc } from "../formula/evaluate";
import type { CalcGraphSpec } from "../formula/graph";
import { resolveCarryForward } from "../valuation/realized";
import { selectShownTotals } from "./totalSelection";
import { compareMonth, monthRange } from "@/lib/dates";

const recomputeSchema = z.object({
  scenarioId: z.string().min(1),
});
export type RecomputeValueSummaryArgs = z.infer<typeof recomputeSchema>;

/** Per-card realized/estimated breakdown (minor units). */
export interface PerUseCaseEntry {
  cardId: string;
  cardName: string;
  valueCategory: string;
  realizedMinor: number;
  estimatedMinor: number;
}

/** One point in the benefit-over-time series (minor units). */
export interface OverTimeEntry {
  month: string; // YYYY-MM
  realizedMinor: number;
  estimatedMinor: number;
  cumulativeRealizedMinor: number;
  cumulativeEstimatedMinor: number;
}

export interface ValueSummaryRow {
  id: string;
  scenarioId: string;
  realizedToDateMinor: number;
  estimatedToDateMinor: number;
  perUseCaseJson: PerUseCaseEntry[];
  overTimeJson: OverTimeEntry[];
}

export interface ScenarioSummaryData {
  realizedToDateMinor: number;
  estimatedToDateMinor: number;
  perUseCase: PerUseCaseEntry[];
  overTime: OverTimeEntry[];
  /** Elapsed months the roll-up spans (min→max measured month, inclusive). */
  months: string[];
}

// ── row shapes read from the repo ────────────────────────────────────
interface CardRow {
  id: string;
  name: string;
  valueCategory: string;
  order: number;
}
interface CalcRow {
  id: string;
  mode: string;
}
interface InputRow {
  id: string;
  refName: string;
  type: string;
  category: string | null;
  valueNumber: number | null;
  valueMinor: number | null;
  valueMode: string;
  locked: boolean;
  globalInputId: string | null;
  linkedFromSubtotalId: string | null;
  projectionSnapshotJson: unknown;
}
interface SubtotalRow {
  id: string;
  refName: string;
  ast: unknown;
}
interface TotalRow {
  refName: string;
  ast: unknown;
  shownOnCard: boolean;
}
interface GlobalRow {
  id: string;
  type: string;
  valueNumber: number | null;
  valueMinor: number | null;
}
interface MeasurementRow {
  month: string;
  value: number;
}

/** Resolve a leaf input's numeric value: money → minor units, others → raw; globals dereferenced. */
function resolveInputValue(inp: InputRow, globals: Map<string, GlobalRow>): number {
  if (inp.globalInputId) {
    const g = globals.get(inp.globalInputId);
    if (g) return g.type === "Currency" ? g.valueMinor ?? 0 : g.valueNumber ?? 0;
    return 0;
  }
  return inp.type === "Currency" ? inp.valueMinor ?? 0 : inp.valueNumber ?? 0;
}

/** The frozen projected value of the converted driver (Currency → minor units), or null. */
function resolveProjected(baseline: InputRow | undefined): number | null {
  if (!baseline) return null;
  const snap = baseline.projectionSnapshotJson as
    | { projectedValueNumber?: number | null; projectedValueMinor?: number | null }
    | null
    | undefined;
  if (!snap) return null;
  const v = baseline.type === "Currency" ? snap.projectedValueMinor : snap.projectedValueNumber;
  return v == null ? null : v;
}

interface TrackedCalc {
  cardId: string;
  spec: CalcGraphSpec;
  baseScope: Record<string, number>;
  improvementRef: string;
  totalRefNames: string[];
  measurements: { month: string; value: number }[];
  projectedBaseline: number | null;
}

/**
 * The pure-ish core: read the scenario's tracking calcs through the repo, then compute the
 * roll-up with CA4's evaluator. Shared by the kernel mutation and by read/test callers. `repo`
 * is any TenantRepo (a tx repo inside the mutation, the default repo for a read).
 */
export async function computeScenarioSummaryData(
  repo: TenantRepo,
  workspaceId: string,
  scenarioId: string,
): Promise<ScenarioSummaryData> {
  const globalsList = await repo.findMany<GlobalRow>("GlobalInput", workspaceId);
  const globals = new Map(globalsList.map((g) => [g.id, g]));

  const cards = await repo.findMany<CardRow>("UseCaseCard", workspaceId, { scenarioId }, { orderBy: { order: "asc" } });

  const tracked: TrackedCalc[] = [];
  const measuredMonths = new Set<string>();

  for (const card of cards) {
    const calcs = await repo.findMany<CalcRow>("Calculation", workspaceId, { useCaseCardId: card.id });
    for (const calc of calcs) {
      if (calc.mode !== "tracking") continue; // only converted calcs carry actuals
      const inputs = await repo.findMany<InputRow>("CalcInput", workspaceId, { calculationId: calc.id });
      const subs = await repo.findManyChild<SubtotalRow>("Subtotal", { calculationId: calc.id });
      const tots = await repo.findManyChild<TotalRow>("Total", { calculationId: calc.id });

      const improvement = inputs.find((i) => i.category === "ImprovementMetric" || i.valueMode === "timeseries");
      if (!improvement) continue; // not a convertible/tracked calc
      const baseline = inputs.find((i) => i.locked && i.projectionSnapshotJson != null);

      // build the eval graph (all inputs are leaves; linked inputs become derived edges)
      const subRefById = new Map(subs.map((s) => [s.id, s.refName]));
      const linkedInputs = inputs
        .filter((i) => i.linkedFromSubtotalId && subRefById.has(i.linkedFromSubtotalId))
        .map((i) => ({ refName: i.refName, fromRefName: subRefById.get(i.linkedFromSubtotalId!)! }));
      const linkedRefs = new Set(linkedInputs.map((l) => l.refName));

      const spec: CalcGraphSpec = {
        inputRefs: inputs.map((i) => i.refName),
        subtotals: subs.map((s) => ({ refName: s.refName, ast: s.ast as AstNode })),
        totals: tots.map((t) => ({ refName: t.refName, ast: t.ast as AstNode })),
        linkedInputs,
      };

      const baseScope: Record<string, number> = {};
      for (const inp of inputs) {
        if (inp.id === improvement.id) continue; // fed per-month
        if (linkedRefs.has(inp.refName)) continue; // derived from a subtotal, not a leaf value
        baseScope[inp.refName] = resolveInputValue(inp, globals);
      }

      const measurements = await repo.findMany<MeasurementRow>(
        "Measurement",
        workspaceId,
        { calcInputId: improvement.id },
        { orderBy: { month: "asc" } },
      );
      for (const m of measurements) measuredMonths.add(m.month);

      tracked.push({
        cardId: card.id,
        spec,
        baseScope,
        improvementRef: improvement.refName,
        // Roll up only the Totals the customer sees on the card — the SAME selection rule the
        // projection spine applies (caseViewService.evaluateInstanceCalc), so realized/estimated
        // cannot diverge from the agreed case when a hidden intermediate Total exists (B1).
        totalRefNames: selectShownTotals(tots).map((t) => t.refName),
        measurements: measurements.map((m) => ({ month: m.month, value: m.value })),
        projectedBaseline: resolveProjected(baseline),
      });
    }
  }

  // Window = earliest→latest measured month across the whole scenario (inclusive).
  const monthsSorted = [...measuredMonths].sort(compareMonth);
  const months = monthsSorted.length > 0 ? monthRange(monthsSorted[0]!, monthsSorted[monthsSorted.length - 1]!) : [];

  // Per-month fractional accumulators (rounded once at the end → no drift).
  const realizedFrac = months.map(() => 0);
  const estimatedFrac = months.map(() => 0);
  const perCardRealizedFrac = new Map<string, number>();
  const perCardEstimatedFrac = new Map<string, number>();

  for (const tc of tracked) {
    const carried = resolveCarryForward(months, tc.measurements);
    let cardR = perCardRealizedFrac.get(tc.cardId) ?? 0;
    let cardE = perCardEstimatedFrac.get(tc.cardId) ?? 0;

    for (let i = 0; i < months.length; i++) {
      const measured = carried[i]!.value;

      for (const totalRef of tc.totalRefNames) {
        // realized — only once a measurement exists at/before this month
        if (measured !== null) {
          const scope = { ...tc.baseScope, [tc.improvementRef]: measured };
          const annual = evaluateCalc(tc.spec, scope).totals[totalRef];
          if (annual !== undefined) {
            realizedFrac[i]! += annual / 12;
            cardR += annual / 12;
          }
        }
        // estimated — the frozen projected value, constant across the window
        if (tc.projectedBaseline !== null) {
          const scope = { ...tc.baseScope, [tc.improvementRef]: tc.projectedBaseline };
          const annual = evaluateCalc(tc.spec, scope).totals[totalRef];
          if (annual !== undefined) {
            estimatedFrac[i]! += annual / 12;
            cardE += annual / 12;
          }
        }
      }
    }
    perCardRealizedFrac.set(tc.cardId, cardR);
    perCardEstimatedFrac.set(tc.cardId, cardE);
  }

  // Build the cumulative series, rounding the running total at each month.
  const overTime: OverTimeEntry[] = [];
  let runR = 0;
  let runE = 0;
  let prevR = 0;
  let prevE = 0;
  for (let i = 0; i < months.length; i++) {
    runR += realizedFrac[i]!;
    runE += estimatedFrac[i]!;
    const curR = Math.round(runR);
    const curE = Math.round(runE);
    overTime.push({
      month: months[i]!,
      realizedMinor: curR - prevR,
      estimatedMinor: curE - prevE,
      cumulativeRealizedMinor: curR,
      cumulativeEstimatedMinor: curE,
    });
    prevR = curR;
    prevE = curE;
  }

  const perUseCase: PerUseCaseEntry[] = cards
    .filter((c) => perCardRealizedFrac.has(c.id) || perCardEstimatedFrac.has(c.id))
    .map((c) => ({
      cardId: c.id,
      cardName: c.name,
      valueCategory: c.valueCategory,
      realizedMinor: Math.round(perCardRealizedFrac.get(c.id) ?? 0),
      estimatedMinor: Math.round(perCardEstimatedFrac.get(c.id) ?? 0),
    }));

  return {
    realizedToDateMinor: prevR,
    estimatedToDateMinor: prevE,
    perUseCase,
    overTime,
    months,
  };
}

export async function recomputeValueSummary(ctx: AuthContext, args: RecomputeValueSummaryArgs) {
  return runMutation<RecomputeValueSummaryArgs, ValueSummaryRow>({
    ctx,
    permission: "edit",
    action: "value_summary.recompute",
    auditObjectType: "ValueSummary",
    schema: recomputeSchema,
    rawArgs: args,
    object: { type: "Scenario", id: args.scenarioId },
    mutate: async (tx, a, rt) => {
      await tx.findByIdOrThrow("Scenario", ctx.workspaceId, a.scenarioId);

      const data = await computeScenarioSummaryData(tx, ctx.workspaceId, a.scenarioId);

      const existing = await tx.findFirstChild<ValueSummaryRow>("ValueSummary", { scenarioId: a.scenarioId });
      const write = {
        realizedToDateMinor: data.realizedToDateMinor,
        estimatedToDateMinor: data.estimatedToDateMinor,
        perUseCaseJson: data.perUseCase,
        overTimeJson: data.overTime,
        computedAt: new Date(rt.clock.now()),
      };
      let row: ValueSummaryRow;
      if (existing) {
        row = await tx.updateChild<ValueSummaryRow>("ValueSummary", { id: existing.id }, write);
      } else {
        row = await tx.createChild<ValueSummaryRow>("ValueSummary", { id: rt.idGen.next(), scenarioId: a.scenarioId, ...write });
      }

      return {
        result: row,
        objectId: row.id,
        events: [
          {
            type: "value_summary.recomputed",
            entityType: "ValueSummary",
            entityId: row.id,
            payload: { scenarioId: a.scenarioId, realizedToDateMinor: data.realizedToDateMinor },
          },
        ],
      };
    },
  }) as Promise<ValueSummaryRow>;
}

export async function getValueSummary(ctx: AuthContext, scenarioId: string): Promise<ValueSummaryRow | null> {
  if (!can(ctx, "view")) throw new ForbiddenError("view", "ValueSummary");
  const rt = getRuntime();
  await rt.repo.findByIdOrThrow("Scenario", ctx.workspaceId, scenarioId);
  return rt.repo.findFirstChild<ValueSummaryRow>("ValueSummary", { scenarioId });
}
