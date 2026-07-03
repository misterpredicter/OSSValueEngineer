import { describe, it, expect } from "vitest";
import {
  isMonthKey,
  parseMonth,
  formatMonth,
  compareMonth,
  addMonths,
  monthRange,
  monthsBetween,
} from "./dates";

describe("YYYY-MM month helpers", () => {
  it("validates and parses month keys", () => {
    expect(isMonthKey("2026-01")).toBe(true);
    expect(isMonthKey("2026-13")).toBe(false);
    expect(isMonthKey("2026-1")).toBe(false);
    expect(parseMonth("2026-07")).toEqual({ year: 2026, month: 7 });
    expect(() => parseMonth("bad")).toThrow(RangeError);
  });

  it("formats with zero padding and validates ranges", () => {
    expect(formatMonth(2026, 1)).toBe("2026-01");
    expect(() => formatMonth(2026, 13)).toThrow(RangeError);
    expect(() => formatMonth(2026, 0)).toThrow(RangeError);
  });

  it("compares month keys chronologically", () => {
    expect(compareMonth("2026-01", "2026-02")).toBeLessThan(0);
    expect(compareMonth("2026-02", "2026-01")).toBeGreaterThan(0);
    expect(compareMonth("2026-05", "2026-05")).toBe(0);
    expect(compareMonth("2025-12", "2026-01")).toBeLessThan(0);
  });

  it("adds months across year boundaries", () => {
    expect(addMonths("2026-01", 1)).toBe("2026-02");
    expect(addMonths("2026-12", 1)).toBe("2027-01");
    expect(addMonths("2026-03", -4)).toBe("2025-11");
  });

  it("builds inclusive ranges and counts spans", () => {
    expect(monthRange("2026-01", "2026-03")).toEqual(["2026-01", "2026-02", "2026-03"]);
    expect(monthRange("2026-05", "2026-05")).toEqual(["2026-05"]);
    expect(() => monthRange("2026-05", "2026-01")).toThrow(RangeError);
    expect(monthsBetween("2026-01", "2026-07")).toBe(6);
    expect(monthsBetween("2026-07", "2026-01")).toBe(-6);
  });
});
