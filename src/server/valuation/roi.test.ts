import { describe, it, expect } from "vitest";
import {
  computeValuation,
  annualInvestmentMinor,
  oneTimeInvestmentMinor,
  roiMultiple,
  paybackMonths,
  guardrailFlag,
} from "./roi";
import type { FeeDTO } from "./types";

const recurring = (minor: number): FeeDTO => ({ feeType: "recurring", yearValuesMinor: [minor] });
const oneTime = (minor: number): FeeDTO => ({ feeType: "one_time", yearValuesMinor: [minor] });

describe("investment aggregation", () => {
  it("sums year-1 recurring fees", () => {
    expect(annualInvestmentMinor([recurring(100000), recurring(50000), oneTime(999)])).toBe(150000);
  });
  it("sums one-time fees separately", () => {
    expect(oneTimeInvestmentMinor([recurring(100000), oneTime(50000), oneTime(25000)])).toBe(75000);
  });
});

describe("computeValuation — the golden shape", () => {
  it("computes benefit / investment / roi / payback", () => {
    const v = computeValuation({
      cardBenefitsMinor: [240000, 60000],
      fees: [recurring(100000)],
      guardrail: { minRoi: 3, maxRoi: 15 },
    });
    expect(v.annualBenefitMinor).toBe(300000);
    expect(v.annualInvestmentMinor).toBe(100000);
    expect(v.roiMultiple).toBe(3);
    expect(v.paybackMonths).toBe(4); // 12 * 100000 / 300000
    expect(v.guardrailFlag).toBe(false);
  });

  it("amortizes one-time fees into payback only (not ROI)", () => {
    const v = computeValuation({
      cardBenefitsMinor: [300000],
      fees: [recurring(100000), oneTime(50000)],
      guardrail: null,
    });
    expect(v.roiMultiple).toBe(3); // one-time excluded from ROI denominator
    expect(v.paybackMonths).toBe(6); // 12 * (100000 + 50000) / 300000
  });
});

describe("guardrail boundaries (exactly at min / max is IN band)", () => {
  const band = { minRoi: 3, maxRoi: 15 };
  it("roi exactly at min is not flagged", () => {
    expect(guardrailFlag(3, band)).toBe(false);
  });
  it("roi exactly at max is not flagged", () => {
    expect(guardrailFlag(15, band)).toBe(false);
  });
  it("roi just below min is flagged", () => {
    expect(guardrailFlag(2.9999, band)).toBe(true);
  });
  it("roi just above max is flagged", () => {
    expect(guardrailFlag(15.0001, band)).toBe(true);
  });
  it("null roi is never flagged", () => {
    expect(guardrailFlag(null, band)).toBe(false);
  });
  it("computeValuation flags an out-of-band case", () => {
    const below = computeValuation({ cardBenefitsMinor: [200000], fees: [recurring(100000)], guardrail: band });
    expect(below.roiMultiple).toBe(2);
    expect(below.guardrailFlag).toBe(true);
    const above = computeValuation({ cardBenefitsMinor: [1600000], fees: [recurring(100000)], guardrail: band });
    expect(above.roiMultiple).toBe(16);
    expect(above.guardrailFlag).toBe(true);
  });
});

describe("divide-by-zero → null", () => {
  it("roi is null when investment is zero", () => {
    expect(roiMultiple(300000, 0)).toBeNull();
    const v = computeValuation({ cardBenefitsMinor: [300000], fees: [], guardrail: { minRoi: 3 } });
    expect(v.roiMultiple).toBeNull();
    expect(v.guardrailFlag).toBe(false);
  });
  it("payback is null when benefit is zero, else clamped ≥ 0", () => {
    expect(paybackMonths(0, 100000, 0)).toBeNull();
    expect(paybackMonths(300000, 0, 0)).toBe(0);
  });
});

describe("determinism / no float drift", () => {
  it("identical minor-unit inputs produce identical output", () => {
    const input = { cardBenefitsMinor: [123456, 654321], fees: [recurring(200000)], guardrail: { minRoi: 3, maxRoi: 15 } };
    expect(computeValuation(input)).toEqual(computeValuation(input));
    expect(computeValuation(input).annualBenefitMinor).toBe(777777);
  });
});
