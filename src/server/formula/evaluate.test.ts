import { describe, it, expect } from "vitest";
import { parse } from "./parser";
import { evaluate, evaluateCalc } from "./evaluate";
import { FormulaError } from "./errors";
import type { AstNode } from "./ast";

const ev = (src: string, scope: Record<string, number> = {}) => evaluate(parse(src), scope);

describe("evaluate — arithmetic + precedence", () => {
  it("respects operator precedence", () => {
    expect(ev("2 + 3 * 4")).toBe(14);
    expect(ev("(2 + 3) * 4")).toBe(20);
    expect(ev("10 - 4 - 3")).toBe(3);
    expect(ev("10 % 3")).toBe(1);
    expect(ev("-5 + 2")).toBe(-3);
  });
  it("resolves refs from scope", () => {
    expect(ev("hours * rate", { hours: 10, rate: 50 })).toBe(500);
  });
});

describe("evaluate — allowlisted functions", () => {
  it("min/max/abs/sum/avg", () => {
    expect(ev("min(3, 1, 2)")).toBe(1);
    expect(ev("max(3, 1, 2)")).toBe(3);
    expect(ev("abs(-7)")).toBe(7);
    expect(ev("sum(1, 2, 3, 4)")).toBe(10);
    expect(ev("avg(2, 4, 6)")).toBe(4);
  });
  it("clamp / pow", () => {
    expect(ev("clamp(15, 0, 10)")).toBe(10);
    expect(ev("clamp(-3, 0, 10)")).toBe(0);
    expect(ev("clamp(5, 0, 10)")).toBe(5);
    expect(ev("pow(2, 10)")).toBe(1024);
  });
  it("round is half-away-from-zero (deterministic)", () => {
    expect(ev("round(2.5)")).toBe(3);
    expect(ev("round(-2.5)")).toBe(-3);
    expect(ev("round(2.4)")).toBe(2);
  });
  it("if selects a branch and short-circuits the other", () => {
    expect(ev("if(1, 10, 20)")).toBe(10);
    expect(ev("if(0, 10, 20)")).toBe(20);
    // false branch contains a divide-by-zero that must NOT be evaluated
    expect(ev("if(1, 42, 1 / 0)")).toBe(42);
  });
});

describe("evaluate — guards", () => {
  it("divide by zero throws a typed error", () => {
    let err: unknown;
    try {
      ev("1 / 0");
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(FormulaError);
    expect((err as FormulaError).code).toBe("divide_by_zero");
  });
  it("modulo by zero throws divide_by_zero", () => {
    expect(() => ev("5 % 0")).toThrowError(/modulo by zero/);
  });
  it("non-finite results throw (pow-bomb → Infinity)", () => {
    let err: unknown;
    try {
      ev("pow(10, 1000)");
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(FormulaError);
    expect((err as FormulaError).code).toBe("non_finite");
  });
  it("an unresolved ref throws unresolved_scope", () => {
    let err: unknown;
    try {
      ev("missing + 1");
    } catch (e) {
      err = e;
    }
    expect((err as FormulaError).code).toBe("unresolved_scope");
  });
  it("a NaN/Infinity supplied via scope is rejected", () => {
    expect(() => evaluate(parse("x + 1"), { x: Infinity })).toThrowError(/non-finite/);
  });
  it("op-count cap fires without hanging", () => {
    // A wide sum evaluated under a tiny op budget must bail deterministically.
    const wide = "sum(" + Array.from({ length: 50 }, (_, i) => String(i)).join(", ") + ")";
    let err: unknown;
    try {
      evaluate(parse(wide), {}, { maxOps: 5 });
    } catch (e) {
      err = e;
    }
    expect((err as FormulaError).code).toBe("ops_exceeded");
  });
});

describe("evaluate — determinism", () => {
  it("identical inputs produce identical output", () => {
    const ast = parse("(a + b) * pow(c, 2) - avg(a, b)");
    const scope = { a: 3, b: 7, c: 4 };
    const first = evaluate(ast, scope);
    const second = evaluate(ast, scope);
    expect(first).toBe(second);
    expect(first).toBe((3 + 7) * 16 - 5);
  });
});

describe("evaluateCalc — memoized topo order", () => {
  it("computes subtotals then totals with each derived node once", () => {
    // hours = tickets * minutes / 60 ; annual = hours * rate * 12
    const hoursAst: AstNode = {
      kind: "binop",
      op: "/",
      left: { kind: "binop", op: "*", left: { kind: "ref", refName: "tickets" }, right: { kind: "ref", refName: "minutes" } },
      right: { kind: "num", value: 60 },
    };
    const annualAst: AstNode = {
      kind: "binop",
      op: "*",
      left: { kind: "binop", op: "*", left: { kind: "ref", refName: "hours" }, right: { kind: "ref", refName: "rate" } },
      right: { kind: "num", value: 12 },
    };
    const result = evaluateCalc(
      {
        inputRefs: ["tickets", "minutes", "rate"],
        subtotals: [{ refName: "hours", ast: hoursAst }],
        totals: [{ refName: "annual", ast: annualAst }],
      },
      { tickets: 4000, minutes: 6, rate: 50 },
    );
    // hours = 4000*6/60 = 400 ; annual = 400*50*12 = 240000
    expect(result.derived.hours).toBe(400);
    expect(result.totals.annual).toBe(240000);
  });
});
