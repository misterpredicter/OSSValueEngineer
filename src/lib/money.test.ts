import { describe, it, expect } from "vitest";
import { toMinor, fromMinor, formatMoney, sumMinor, minorExponent } from "./money";

describe("money helpers", () => {
  it("round-trips major <-> minor units for 2-decimal currencies", () => {
    for (const major of [0, 1, 12.34, 999999.99, -45.67]) {
      const minor = toMinor(major, "USD");
      expect(Number.isInteger(minor)).toBe(true);
      expect(fromMinor(minor, "USD")).toBeCloseTo(major, 10);
    }
  });

  it("honors currency minor-unit exponents", () => {
    expect(minorExponent("JPY")).toBe(0);
    expect(minorExponent("KWD")).toBe(3);
    expect(minorExponent("usd")).toBe(2);
    expect(toMinor(1000, "JPY")).toBe(1000); // no cents
    expect(toMinor(1.234, "KWD")).toBe(1234); // 3 minor digits
  });

  it("rounds half away from zero deterministically", () => {
    expect(toMinor(0.005, "USD")).toBe(1);
    expect(toMinor(-0.005, "USD")).toBe(-1);
    expect(toMinor(2.675, "USD")).toBe(268);
  });

  it("rejects non-finite input and non-integer minor units", () => {
    expect(() => toMinor(Number.NaN)).toThrow(RangeError);
    expect(() => toMinor(Infinity)).toThrow(RangeError);
    expect(() => fromMinor(1.5)).toThrow(RangeError);
    expect(() => sumMinor([1, 2.5])).toThrow(RangeError);
  });

  it("sums minor units without float drift", () => {
    expect(sumMinor([10, 20, 30])).toBe(60);
    expect(sumMinor([])).toBe(0);
  });

  it("formats money at the serializer boundary", () => {
    expect(formatMoney(123456, "USD", "en-US")).toBe("$1,234.56");
    expect(formatMoney(1000, "JPY", "en-US")).toContain("1,000");
  });
});
