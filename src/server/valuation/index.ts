/**
 * Valuation engine (CA4) public surface. Pure functions over minor-unit DTOs; no framework
 * imports, no `eval`. `guardrailFlag` is INTERNAL ONLY and must never be serialized externally.
 */

export * from "./types";
export {
  computeValuation,
  annualInvestmentMinor,
  oneTimeInvestmentMinor,
  roiMultiple,
  paybackMonths,
  guardrailFlag,
} from "./roi";
export { resolveCarryForward, realizedToDateMinor, realizedFromMonthlyBenefits } from "./realized";
