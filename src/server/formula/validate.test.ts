import { describe, it, expect } from "vitest";
import { validateAst, validateCalc, assertDistribution } from "./validate";
import { FormulaError } from "./errors";
import { buildRefIndex } from "./refs";
import type { AstNode } from "./ast";

const ref = (r: string): AstNode => ({ kind: "ref", refName: r });
const bin = (op: "+" | "*", l: AstNode, r: AstNode): AstNode => ({ kind: "binop", op, left: l, right: r });

function code(fn: () => unknown): string | undefined {
  try {
    fn();
  } catch (e) {
    return e instanceof FormulaError ? e.code : "not-formula-error";
  }
  return undefined;
}

describe("validateAst — structural", () => {
  it("accepts a well-formed tree", () => {
    expect(validateAst(bin("*", ref("a"), { kind: "num", value: 2 }))).toBeTruthy();
  });
  it("rejects a disallowed function", () => {
    expect(code(() => validateAst({ kind: "call", fn: "sqrt", args: [ref("a")] }))).toBe("shape");
  });
  it("rejects a bad binop", () => {
    expect(code(() => validateAst({ kind: "binop", op: "^", left: ref("a"), right: ref("b") }))).toBe("shape");
  });
  it("rejects wrong arity (pow with one arg)", () => {
    expect(code(() => validateAst({ kind: "call", fn: "pow", args: [ref("a")] }))).toBe("shape");
  });
  it("rejects a non-finite literal", () => {
    expect(code(() => validateAst({ kind: "num", value: Infinity }))).toBe("shape");
  });
  it("rejects nesting past the depth cap", () => {
    let node: AstNode = ref("a");
    for (let i = 0; i < 40; i++) node = { kind: "unary", op: "-", arg: node };
    expect(code(() => validateAst(node))).toBe("depth_exceeded");
  });
  it("rejects trees past the node cap", () => {
    // A wide (shallow) sum keeps depth small so the NODE cap fires, not the depth cap.
    const args: AstNode[] = Array.from({ length: 600 }, () => ({ kind: "num", value: 1 }));
    expect(code(() => validateAst({ kind: "call", fn: "sum", args }))).toBe("nodes_exceeded");
  });
});

describe("validateAst — reference resolution", () => {
  const index = buildRefIndex({ inputs: ["a", "b"], subtotals: ["s"], globals: ["g"] });

  it("resolves known refs", () => {
    expect(validateAst(bin("+", ref("a"), ref("s")), { index })).toBeTruthy();
  });
  it("rejects an unknown ref", () => {
    expect(code(() => validateAst(ref("nope"), { index }))).toBe("unknown_ref");
  });
  it("rejects an ambiguous ref (matches input AND global)", () => {
    const ambig = buildRefIndex({ inputs: ["x"], globals: ["x"] });
    expect(code(() => validateAst(ref("x"), { index: ambig }))).toBe("ambiguous_ref");
  });
  it("rejects a cross-object/tenant reference", () => {
    const foreign = new Set(["other_calc_subtotal"]);
    expect(code(() => validateAst(ref("other_calc_subtotal"), { index, foreignRefs: foreign }))).toBe("cross_object_ref");
  });
});

describe("validateCalc — graph + cycles", () => {
  it("accepts an acyclic calc", () => {
    const v = validateCalc({
      inputRefs: ["tickets", "minutes", "rate"],
      subtotals: [{ refName: "hours", ast: bin("*", ref("tickets"), ref("minutes")) }],
      totals: [{ refName: "annual", ast: bin("*", ref("hours"), ref("rate")) }],
    });
    // dependencies come before dependents
    expect(v.order.indexOf("hours")).toBeLessThan(v.order.indexOf("annual"));
  });
  it("rejects a cycle and reports the path", () => {
    let err: unknown;
    try {
      validateCalc({
        inputRefs: [],
        subtotals: [
          { refName: "a", ast: ref("b") },
          { refName: "b", ast: ref("a") },
        ],
        totals: [],
      });
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(FormulaError);
    expect((err as FormulaError).code).toBe("cycle");
    expect((err as FormulaError).cyclePath).toBeDefined();
    // the cycle path names both nodes and closes the loop
    const path = (err as FormulaError).cyclePath!;
    expect(path[0]).toBe(path[path.length - 1]);
  });
  it("rejects a total referencing an unknown ref", () => {
    expect(
      code(() =>
        validateCalc({ inputRefs: ["a"], subtotals: [], totals: [{ refName: "t", ast: ref("ghost") }] }),
      ),
    ).toBe("unknown_ref");
  });
});

describe("assertDistribution", () => {
  it("accepts siblings summing to 1.0", () => {
    expect(() => assertDistribution([0.25, 0.25, 0.5])).not.toThrow();
  });
  it("accepts within tolerance", () => {
    expect(() => assertDistribution([0.3333, 0.3333, 0.3334])).not.toThrow();
  });
  it("rejects a distribution that does not sum to 1.0", () => {
    expect(code(() => assertDistribution([0.5, 0.4]))).toBe("distribution");
  });
});
