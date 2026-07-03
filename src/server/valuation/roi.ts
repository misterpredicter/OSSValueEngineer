/**
 * ROI / payback / guardrail — pure functions over minor-unit DTOs (blueprint §B.4).
 *
 *   annualBenefit     = Σ card Totals
 *   annualInvestment  = Σ recurring fees (year 1)          — used for the ROI multiple
 *   oneTimeInvestment = Σ one-time fees                    — amortized into year 1 for payback
 *   roiMultiple       = annualBenefit / annualInvestment   — ÷0 → null
 *   paybackMonths     = 12 * (annualInvestment + oneTime) / annualBenefit — ÷0 → null, clamped ≥0
 *   guardrailFlag     = roi strictly outside [minRoi, maxRoi] — INTERNAL ONLY
 */

import { sumMinor } from "../../lib/money";
import type { FeeDTO, GuardrailDTO, ValuationInput, ValuationResult } from "./types";

/** Sum year-1 recurring fees (minor units). */
export function annualInvestmentMinor(fees: readonly FeeDTO[]): number {
  const recurring = fees.filter((f) => f.feeType === "recurring").map((f) => f.yearValuesMinor[0] ?? 0);
  return sumMinor(recurring);
}

/** Sum one-time fees across all their year values (minor units). */
export function oneTimeInvestmentMinor(fees: readonly FeeDTO[]): number {
  const oneTime = fees.filter((f) => f.feeType === "one_time").flatMap((f) => f.yearValuesMinor);
  return sumMinor(oneTime);
}

/** annualBenefit / annualInvestment. Returns null on ÷0 or non-finite (upstream shows "—"). */
export function roiMultiple(annualBenefitMinorValue: number, annualInvestmentMinorValue: number): number | null {
  if (annualInvestmentMinorValue === 0) return null;
  const roi = annualBenefitMinorValue / annualInvestmentMinorValue;
  return Number.isFinite(roi) ? roi : null;
}

/** Whole months to recover investment (recurring + one-time). ÷0 → null; clamped ≥ 0. */
export function paybackMonths(
  annualBenefitMinorValue: number,
  annualInvestmentMinorValue: number,
  oneTimeMinorValue: number,
): number | null {
  if (annualBenefitMinorValue === 0) return null;
  const raw = (12 * (annualInvestmentMinorValue + oneTimeMinorValue)) / annualBenefitMinorValue;
  if (!Number.isFinite(raw)) return null;
  return Math.max(0, Math.round(raw));
}

/**
 * Guardrail breach flag. `true` only when roi is a number STRICTLY outside the band — exactly at
 * `minRoi` or `maxRoi` is in-band (not flagged). Null roi is never flagged. INTERNAL ONLY.
 */
export function guardrailFlag(roi: number | null, guardrail?: GuardrailDTO | null): boolean {
  if (roi === null || guardrail == null) return false;
  const { minRoi, maxRoi } = guardrail;
  if (minRoi != null && roi < minRoi) return true;
  if (maxRoi != null && roi > maxRoi) return true;
  return false;
}

/** Compute the full valuation for a scenario from per-card benefits + fees + guardrail. */
export function computeValuation(input: ValuationInput): ValuationResult {
  const annualBenefit = sumMinor(input.cardBenefitsMinor);
  const annualInvestment = annualInvestmentMinor(input.fees);
  const oneTime = oneTimeInvestmentMinor(input.fees);
  const roi = roiMultiple(annualBenefit, annualInvestment);
  return {
    annualBenefitMinor: annualBenefit,
    annualInvestmentMinor: annualInvestment,
    oneTimeInvestmentMinor: oneTime,
    roiMultiple: roi,
    paybackMonths: paybackMonths(annualBenefit, annualInvestment, oneTime),
    guardrailFlag: guardrailFlag(roi, input.guardrail),
  };
}
