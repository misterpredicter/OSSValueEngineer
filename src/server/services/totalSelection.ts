/**
 * Shared total-selection rule for the estimate→actual spine.
 *
 * A tracking calc may carry hidden intermediate Totals (`shownOnCard=false`) alongside the
 * card Total the customer agreed to (`shownOnCard=true`). Both the PROJECTION spine
 * (`caseViewService.evaluateInstanceCalc`) and the REALIZATION spine
 * (`valueSummaryService.computeScenarioSummaryData`) must roll up the SAME subset of Totals, or
 * realized/estimated diverge from the case the customer signed (review finding B1).
 *
 * The rule (single source of truth): sum only the Totals flagged `shownOnCard`; fall back to ALL
 * Totals only when none are shown (so a calc that never sets the flag still produces a benefit).
 */
export function selectShownTotals<T extends { shownOnCard: boolean }>(totals: readonly T[]): T[] {
  const shown = totals.filter((t) => t.shownOnCard);
  return shown.length > 0 ? shown : [...totals];
}
