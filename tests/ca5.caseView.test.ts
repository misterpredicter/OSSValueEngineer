/**
 * CA5 read-model tests: `caseViewService` aggregates the case graph and runs CA4's engine to
 * produce a fully-computed `CaseView`, and `toExternalCaseView` redacts it for the share shell.
 *
 * Integration test against the sandbox SQLite DB (run `prisma db push` on tmp-ca5.db first).
 * Builds on the CA3 fixture (Contoso Expansion: a cost card + a revenue card + one recurring fee).
 */

import { beforeEach, describe, expect, it } from "vitest";
import { buildFixture, resetDatabase } from "./fixtures/builder";
import { getCaseView, toExternalCaseView } from "@/server/services/caseViewService";

beforeEach(async () => {
  await resetDatabase();
});

describe("getCaseView — computed valuation", () => {
  it("evaluates each card's stored AST into a benefit and rolls up ROI/payback", async () => {
    const fx = await buildFixture();
    const view = await getCaseView(fx.ctx, fx.businessCaseId);
    expect(view).not.toBeNull();

    const baseline = view!.scenarios.find((s) => s.kind === "baseline")!;
    expect(baseline.cards).toHaveLength(2);

    const support = baseline.cards.find((c) => c.name === "Reduce support handling cost")!;
    const upsell = baseline.cards.find((c) => c.name === "Increase upsell revenue")!;

    // 4000 tickets * 5 min / 60 = 333.33 hrs; * 7500 (minor $/hr) * 12 = 30,000,000 minor.
    expect(support.benefitMinor).toBe(30_000_000);
    // 50 deals * 20000 (minor) = 1,000,000 monthly; * 12 = 12,000,000 minor.
    expect(upsell.benefitMinor).toBe(12_000_000);

    expect(baseline.valuation.annualBenefitMinor).toBe(42_000_000);
    // recurring fee year-1 = 1,200,000 minor.
    expect(baseline.valuation.annualInvestmentMinor).toBe(1_200_000);
    expect(baseline.valuation.roiMultiple).toBeCloseTo(35, 6);
    // No guardrail configured in the base fixture → never flagged.
    expect(baseline.valuation.guardrailFlag).toBe(false);
  });

  it("carries a plain-language trail for each subtotal/total (formula bar for humans)", async () => {
    const fx = await buildFixture();
    const view = await getCaseView(fx.ctx, fx.businessCaseId);
    const support = view!.scenarios[0]!.cards.find((c) => c.name === "Reduce support handling cost")!;
    const total = support.totals.find((t) => t.name === "Annual savings")!;
    // References render as labels, operators as words (no raw AST leaks to the UI).
    expect(total.plain).toContain("Hours saved / month");
    expect(total.plain).toContain("times");
    expect(total.plain).not.toContain("{");
  });

  it("resolves a by-reference global input into the card value", async () => {
    const fx = await buildFixture();
    const view = await getCaseView(fx.ctx, fx.businessCaseId);
    const support = view!.scenarios[0]!.cards.find((c) => c.name === "Reduce support handling cost")!;
    const hourly = support.inputs.find((i) => i.refName === "hourly_cost")!;
    expect(hourly.fromGlobal).toBe(true);
    expect(hourly.value).toBe(7500);
  });

  it("returns null for a cross-tenant / unknown id (404 semantics)", async () => {
    const fx = await buildFixture();
    const view = await getCaseView(fx.ctx, "bc_does_not_exist");
    expect(view).toBeNull();
  });
});

describe("toExternalCaseView — redaction for /share", () => {
  it("strips the guardrail flag, investment breakdown, and input provenance", async () => {
    const fx = await buildFixture();
    const view = await getCaseView(fx.ctx, fx.businessCaseId);
    const ext = toExternalCaseView(view!);

    // Serialize the whole external DTO and prove no internal field name is present.
    const json = JSON.stringify(ext);
    expect(json).not.toContain("guardrailFlag");
    expect(json).not.toContain("annualInvestmentMinor");
    expect(json).not.toContain("source");
    expect(json).not.toContain("assumption");

    // The value story survives.
    expect(ext.scenarios[0]!.annualBenefitMinor).toBe(42_000_000);
    expect(ext.scenarios[0]!.roiMultiple).toBeCloseTo(35, 6);
    // Only the primary scenario by default (progressive disclosure).
    expect(ext.scenarios).toHaveLength(1);
  });

  it("includes annual investment ONLY when the seller opts in", async () => {
    const fx = await buildFixture();
    const view = await getCaseView(fx.ctx, fx.businessCaseId);
    const withInvest = toExternalCaseView(view!, { showInvestment: true });
    expect(withInvest.scenarios[0]!.annualInvestmentMinor).toBe(1_200_000);
  });
});
