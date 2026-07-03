import { describe, it, expect } from "vitest";
import { resolveCarryForward, realizedToDateMinor, realizedFromMonthlyBenefits } from "./realized";
import type { AstNode } from "../formula/ast";
import type { RealizedToDateSpec } from "./types";

describe("resolveCarryForward", () => {
  it("carries a measurement forward until a later month overrides it", () => {
    const months = ["2026-01", "2026-02", "2026-03", "2026-04", "2026-05", "2026-06"];
    const measurements = [
      { month: "2026-01", value: 10 },
      { month: "2026-04", value: 20 },
    ];
    const out = resolveCarryForward(months, measurements);
    expect(out.map((e) => e.value)).toEqual([10, 10, 10, 20, 20, 20]);
    // the carried source months are correct
    expect(out[2]!.sourceMonth).toBe("2026-01");
    expect(out[3]!.sourceMonth).toBe("2026-04");
  });

  it("is null before the first measurement", () => {
    const out = resolveCarryForward(["2025-12", "2026-01"], [{ month: "2026-01", value: 5 }]);
    expect(out[0]).toEqual({ month: "2025-12", value: null, sourceMonth: null });
    expect(out[1]!.value).toBe(5);
  });

  it("tolerates out-of-order measurement input", () => {
    const out = resolveCarryForward(
      ["2026-01", "2026-02", "2026-03"],
      [
        { month: "2026-03", value: 30 },
        { month: "2026-01", value: 10 },
      ],
    );
    expect(out.map((e) => e.value)).toEqual([10, 10, 30]);
  });
});

// benefit (annual) = imp * rate ; monthly = annual / 12
const benefitAst: AstNode = { kind: "binop", op: "*", left: { kind: "ref", refName: "imp" }, right: { kind: "ref", refName: "rate" } };

const spec = (measurements: { month: string; value: number }[]): RealizedToDateSpec => ({
  months: ["2026-01", "2026-02", "2026-03", "2026-04", "2026-05", "2026-06"],
  measurements,
  improvementRefName: "imp",
  calc: { inputRefs: ["imp", "rate"], subtotals: [], totals: [{ refName: "benefit", ast: benefitAst }] },
  totalRefName: "benefit",
  baseScope: { rate: 1200 },
});

describe("realizedToDateMinor — carry-forward through the same evaluator", () => {
  it("sums monthly realized benefit with carry-forward", () => {
    // 01-03 @ imp=10 → monthly 10*1200/12 = 1000 (×3 = 3000)
    // 04-06 @ imp=20 → monthly 20*1200/12 = 2000 (×3 = 6000)
    const realized = realizedToDateMinor(
      spec([
        { month: "2026-01", value: 10 },
        { month: "2026-04", value: 20 },
      ]),
    );
    expect(realized).toBe(9000);
  });

  it("months before the first measurement contribute nothing", () => {
    const realized = realizedToDateMinor(spec([{ month: "2026-04", value: 20 }]));
    // only 04,05,06 realize → 3 × 2000 = 6000
    expect(realized).toBe(6000);
  });

  it("is deterministic (no drift across runs)", () => {
    const s = spec([
      { month: "2026-01", value: 7 },
      { month: "2026-03", value: 13 },
    ]);
    expect(realizedToDateMinor(s)).toBe(realizedToDateMinor(s));
  });
});

describe("realizedFromMonthlyBenefits", () => {
  it("sums and rounds once", () => {
    expect(realizedFromMonthlyBenefits([1000.4, 1000.4, 1000.4])).toBe(3001);
  });
});
