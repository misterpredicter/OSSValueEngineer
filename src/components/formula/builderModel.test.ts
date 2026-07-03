/**
 * CA6 FormulaBuilder model tests: autocomplete ranking, live preview correctness (incl.
 * divide-by-zero), inline cycle rejection, and distribution-sum validation. Pure — runs in the
 * node environment over CA4's engine, no jsdom.
 */

import { describe, it, expect } from "vitest";
import {
  autocompleteSuggestions,
  buildRefCatalog,
  computePreview,
  parseFormula,
  validateDistributionPercent,
  validateDraft,
  type BuilderDraft,
} from "./builderModel";

const baseDraft: BuilderDraft = {
  inputs: [
    { refName: "tickets_per_month", displayName: "Tickets / month", type: "Number", sampleValue: 4000 },
    { refName: "minutes_saved", displayName: "Minutes saved", type: "Number", sampleValue: 5 },
    { refName: "hourly_cost", displayName: "Hourly cost", type: "Currency", sampleValue: 7500 },
  ],
  subtotals: [{ refName: "hours_saved", name: "Hours saved", source: "tickets_per_month * minutes_saved / 60" }],
  totals: [{ refName: "annual_savings", name: "Annual savings", source: "hours_saved * hourly_cost * 12" }],
  globals: [{ name: "Fully-loaded hourly cost", value: 7500 }],
};

describe("autocomplete", () => {
  it("includes inputs, subtotals, totals and globals in the catalog", () => {
    const cat = buildRefCatalog(baseDraft);
    const names = cat.map((s) => s.refName);
    expect(names).toContain("tickets_per_month");
    expect(names).toContain("hours_saved");
    expect(names).toContain("annual_savings");
    expect(names).toContain("Fully-loaded hourly cost");
  });

  it("ranks prefix matches above interior substring matches", () => {
    const cat = buildRefCatalog(baseDraft);
    const res = autocompleteSuggestions(cat, "hourly");
    // "hourly_cost" starts with "hourly" (prefix); "Fully-loaded hourly cost" only matches interior.
    expect(res[0]!.refName).toBe("hourly_cost");
    expect(res.map((s) => s.refName)).toContain("Fully-loaded hourly cost");
  });

  it("substring matches tie-break alphabetically", () => {
    const cat = buildRefCatalog(baseDraft);
    const res = autocompleteSuggestions(cat, "saved").map((s) => s.refName);
    expect(res).toEqual(["hours_saved", "minutes_saved"]);
  });

  it("returns [] when nothing matches and the catalog head when empty", () => {
    const cat = buildRefCatalog(baseDraft);
    expect(autocompleteSuggestions(cat, "zzz")).toEqual([]);
    expect(autocompleteSuggestions(cat, "").length).toBeGreaterThan(0);
  });
});

describe("live preview", () => {
  it("evaluates subtotals and totals over sample values", () => {
    const res = computePreview(baseDraft);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    // hours_saved = 4000 * 5 / 60 = 333.33…
    expect(res.derived.hours_saved).toBeCloseTo(333.3333, 3);
    // annual_savings = hours_saved * 7500 * 12
    expect(res.totals.annual_savings).toBeCloseTo((4000 * 5) / 60 * 7500 * 12, 2);
  });

  it("surfaces divide-by-zero as a typed error, not a throw", () => {
    const res = computePreview({
      inputs: [{ refName: "x", displayName: "X", type: "Number", sampleValue: 10 }],
      subtotals: [{ refName: "bad", name: "Bad", source: "x / 0" }],
      totals: [],
      globals: [],
    });
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.code).toBe("divide_by_zero");
  });
});

describe("inline validation", () => {
  it("accepts a well-formed calc and returns a topological order", () => {
    const v = validateDraft(baseDraft);
    expect(v.ok).toBe(true);
    expect(v.order).toBeTruthy();
  });

  it("rejects a dependency cycle inline with the cycle path", () => {
    const v = validateDraft({
      inputs: [],
      subtotals: [
        { refName: "a", name: "A", source: "b + 1" },
        { refName: "b", name: "B", source: "a + 1" },
      ],
      totals: [],
      globals: [],
    });
    expect(v.ok).toBe(false);
    expect(v.cyclePath && v.cyclePath.length).toBeGreaterThan(0);
    expect(v.issues.some((i) => i.code === "cycle")).toBe(true);
  });

  it("rejects an unknown reference inline", () => {
    const v = validateDraft({
      inputs: [{ refName: "a", displayName: "A", type: "Number" }],
      subtotals: [{ refName: "s", name: "S", source: "a + nope" }],
      totals: [],
      globals: [],
    });
    expect(v.ok).toBe(false);
    expect(v.issues.some((i) => i.code === "unknown_ref")).toBe(true);
  });

  it("reports a formula that fails to parse", () => {
    const parsed = parseFormula("a + * b");
    expect(parsed.ok).toBe(false);
  });
});

describe("distribution sum", () => {
  it("accepts siblings summing to 100% within tolerance", () => {
    expect(validateDistributionPercent([40, 60]).ok).toBe(true);
    expect(validateDistributionPercent([33.33, 33.33, 33.34]).ok).toBe(true);
  });

  it("rejects siblings that do not sum to 100 ± 0.01", () => {
    const r = validateDistributionPercent([40, 50]);
    expect(r.ok).toBe(false);
    expect(r.sum).toBe(90);
    expect(r.message).toMatch(/expected 100%/);
  });
});
