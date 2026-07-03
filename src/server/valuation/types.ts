/**
 * Valuation DTOs. Pure typed inputs/outputs — the valuation functions are pure over these and
 * the services adapt Prisma rows into them. All money is INTEGER MINOR UNITS (blueprint C1).
 */

import type { CalcGraphSpec } from "../formula/graph";
import type { MonthKey } from "../../lib/dates";

export interface FeeDTO {
  feeType: "recurring" | "one_time";
  interval?: string;
  /** Minor-unit amounts, one per contract year (year 1 first). */
  yearValuesMinor: number[];
}

export interface GuardrailDTO {
  minRoi?: number | null;
  maxRoi?: number | null;
}

export interface ValuationInput {
  /** Per-card annual benefit in minor units (already evaluated from each card's Totals). */
  cardBenefitsMinor: number[];
  fees: FeeDTO[];
  guardrail?: GuardrailDTO | null;
}

export interface ValuationResult {
  annualBenefitMinor: number;
  /** Recurring (year-1) investment used for the ROI multiple. */
  annualInvestmentMinor: number;
  /** One-time fees, amortized into year 1 for payback only. */
  oneTimeInvestmentMinor: number;
  /** annualBenefit / annualInvestment; `null` when investment is 0. */
  roiMultiple: number | null;
  /** Whole months to recover investment; `null` when benefit is 0. Clamped ≥ 0. */
  paybackMonths: number | null;
  /**
   * INTERNAL ONLY — true when roi is strictly outside [minRoi, maxRoi]. Never serialized to any
   * external/Present payload (blueprint §B.4, R6).
   */
  guardrailFlag: boolean;
}

// ── realization ──────────────────────────────────────────────────────

export interface MeasurementDTO {
  month: MonthKey; // YYYY-MM
  value: number;
}

export interface CarryForwardEntry {
  month: MonthKey;
  /** Carried-forward value (most recent measurement at or before `month`), or null if none yet. */
  value: number | null;
  /** The month the carried value actually came from, or null. */
  sourceMonth: MonthKey | null;
}

export interface RealizedToDateSpec {
  /** Elapsed contract months to realize benefit over, in order. */
  months: MonthKey[];
  measurements: MeasurementDTO[];
  /** The ImprovementMetric input refName that each measurement feeds. */
  improvementRefName: string;
  /** The tracking calc graph (same shape the projected calc uses). */
  calc: CalcGraphSpec;
  /** Which Total refName is the annual benefit to realize. */
  totalRefName: string;
  /** Resolved values for every OTHER leaf input + global the calc reads (baseline, rates, …). */
  baseScope: Record<string, number>;
  /** Divisor turning an annual benefit into a monthly one. Default 12. */
  monthsPerYear?: number;
}
