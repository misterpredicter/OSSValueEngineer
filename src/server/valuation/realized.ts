/**
 * Value realization — realized-to-date from measured improvement, with CARRY-FORWARD month
 * resolution (blueprint §B.4, C17). A measurement at 2026-01 applies to 02, 03, 04 … until a
 * later month overrides it. Uses the SAME formula evaluator as projection (no divergent path).
 *
 * Money in minor units. Determinism: pure over the DTOs, no clock/random.
 */

import { compareMonth } from "../../lib/dates";
import { evaluateCalc } from "../formula/evaluate";
import type { CarryForwardEntry, MeasurementDTO, RealizedToDateSpec } from "./types";

/**
 * Resolve each target month to the most-recent measurement at or before it (carry-forward).
 * Target months are processed in the order given; measurements may arrive in any order.
 */
export function resolveCarryForward(
  months: readonly string[],
  measurements: readonly MeasurementDTO[],
): CarryForwardEntry[] {
  // sort measurements ascending by month (stable, pure)
  const sorted = [...measurements].sort((a, b) => compareMonth(a.month, b.month));
  return months.map((month) => {
    let chosen: MeasurementDTO | null = null;
    for (const m of sorted) {
      if (compareMonth(m.month, month) <= 0) chosen = m;
      else break;
    }
    return chosen
      ? { month, value: chosen.value, sourceMonth: chosen.month }
      : { month, value: null, sourceMonth: null };
  });
}

/**
 * Realized-to-date benefit in minor units. For each elapsed month, carry the improvement value
 * forward, feed it into the tracking calc, evaluate the target Total (an ANNUAL figure), divide
 * by `monthsPerYear`, and accumulate. Months before the first measurement contribute 0.
 *
 * The fractional monthly minor amounts are summed first and rounded ONCE at the end, so there is
 * no per-month rounding drift.
 */
export function realizedToDateMinor(spec: RealizedToDateSpec): number {
  const monthsPerYear = spec.monthsPerYear ?? 12;
  const carried = resolveCarryForward(spec.months, spec.measurements);

  let total = 0;
  for (const entry of carried) {
    if (entry.value === null) continue; // no measurement yet → no realized benefit
    const inputScope: Record<string, number> = { ...spec.baseScope, [spec.improvementRefName]: entry.value };
    const { totals } = evaluateCalc(spec.calc, inputScope);
    const annual = totals[spec.totalRefName];
    if (annual === undefined) continue;
    total += annual / monthsPerYear;
  }
  return Math.round(total);
}

/** Sum a list of already-computed monthly benefits (minor units). Rounds once. */
export function realizedFromMonthlyBenefits(monthlyMinor: readonly number[]): number {
  return Math.round(monthlyMinor.reduce((s, v) => s + v, 0));
}
