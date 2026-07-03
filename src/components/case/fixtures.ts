/**
 * Deterministic view-model fixtures for CA5 component tests. Plain data (no DB, no services) so
 * component tests are fast and hermetic. Mirrors the shape `caseViewService` produces from the
 * CA3 fixture builder (Contoso Expansion: a cost card + a revenue card, one guardrail band).
 *
 * ROI here is intentionally OUTSIDE the seeded 3×–15× guardrail band so the guardrail-visibility
 * test has a real out-of-band case to assert on.
 */
import type { CaseView, ExternalCaseView } from "./types";

export const fixtureCaseView: CaseView = {
  id: "bc_contoso",
  name: "Contoso Expansion",
  lifecycle: "editing",
  currency: "USD",
  contractLengthMonths: 12,
  ownerUserId: "u_owner",
  dealContext: {
    accountName: "Contoso",
    industry: "Software",
    opportunityName: "Contoso Expansion",
    stage: "Proposal",
    opportunityAmountMinor: 5_000_000,
  },
  guardrail: { minRoi: 3, maxRoi: 15 },
  defaultScenarioId: "sc_baseline",
  scenarios: [
    {
      id: "sc_baseline",
      name: "Baseline",
      kind: "baseline",
      isRealization: false,
      fees: [{ name: "Platform license", feeType: "recurring", interval: "year", yearValuesMinor: [1_200_000] }],
      cards: [
        {
          id: "card_support",
          name: "Reduce support handling cost",
          description: null,
          valueCategory: "cost",
          order: 0,
          inputs: [
            { refName: "tickets_per_month", displayName: "Tickets per month", type: "Number", unit: null, value: 4000, highlighted: false, category: null, source: null, assumption: false, fromGlobal: false },
            { refName: "hourly_cost", displayName: "Fully-loaded hourly cost", type: "Currency", unit: null, value: 7500, highlighted: true, category: null, source: "Benchmark", assumption: false, fromGlobal: true },
          ],
          subtotals: [
            { refName: "hours_saved", name: "Hours saved / month", value: 333.33, plain: "Tickets per month (4000) times Minutes saved per ticket (5) divided by 60" },
          ],
          totals: [
            { refName: "annual_savings", name: "Annual savings", value: 30_000_000, plain: "Hours saved / month times Fully-loaded hourly cost times 12" },
          ],
          benefitMinor: 30_000_000,
          error: null,
        },
        {
          id: "card_upsell",
          name: "Increase upsell revenue",
          description: null,
          valueCategory: "revenue",
          order: 1,
          inputs: [
            { refName: "deals_per_month", displayName: "Deals per month", type: "Number", unit: null, value: 50, highlighted: true, category: null, source: null, assumption: false, fromGlobal: false },
          ],
          subtotals: [],
          totals: [
            { refName: "annual_uplift", name: "Annual uplift", value: 12_000_000, plain: "Monthly uplift times 12" },
          ],
          benefitMinor: 12_000_000,
          error: null,
        },
      ],
      valuation: {
        annualBenefitMinor: 42_000_000,
        annualInvestmentMinor: 1_200_000,
        oneTimeInvestmentMinor: 0,
        roiMultiple: 35,
        paybackMonths: 1,
        guardrailFlag: true,
      },
    },
    {
      id: "sc_conservative",
      name: "Conservative",
      kind: "alternative",
      isRealization: false,
      fees: [{ name: "Platform license", feeType: "recurring", interval: "year", yearValuesMinor: [1_200_000] }],
      cards: [
        {
          id: "card_support_c",
          name: "Reduce support handling cost",
          description: null,
          valueCategory: "cost",
          order: 0,
          inputs: [],
          subtotals: [],
          totals: [{ refName: "annual_savings", name: "Annual savings", value: 6_000_000, plain: "…" }],
          benefitMinor: 6_000_000,
          error: null,
        },
      ],
      valuation: {
        annualBenefitMinor: 6_000_000,
        annualInvestmentMinor: 1_200_000,
        oneTimeInvestmentMinor: 0,
        roiMultiple: 5,
        paybackMonths: 2,
        guardrailFlag: false,
      },
    },
  ],
};

export const fixtureExternalView: ExternalCaseView = {
  id: "bc_contoso",
  name: "Contoso Expansion",
  currency: "USD",
  contractLengthMonths: 12,
  dealContext: { accountName: "Contoso", opportunityName: "Contoso Expansion" },
  scenarios: [
    {
      id: "sc_baseline",
      name: "Baseline",
      annualBenefitMinor: 42_000_000,
      roiMultiple: 35,
      paybackMonths: 1,
      cards: [
        {
          id: "card_support",
          name: "Reduce support handling cost",
          description: null,
          valueCategory: "cost",
          totals: [{ name: "Annual savings", value: 30_000_000, plain: "Hours saved times hourly cost times 12" }],
          benefitMinor: 30_000_000,
        },
      ],
    },
  ],
};
