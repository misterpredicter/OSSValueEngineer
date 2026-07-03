import { describe, expect, it } from "vitest";
import { assertValidAst, collectRefs, renameRef, AstShapeError, type AstNode } from "./astShape";

describe("assertValidAst", () => {
  it("accepts a well-formed tree", () => {
    const ast: AstNode = { kind: "binop", op: "*", left: { kind: "ref", refName: "a" }, right: { kind: "num", value: 2 } };
    expect(assertValidAst(ast)).toBe(ast);
  });
  it("rejects a disallowed function", () => {
    expect(() => assertValidAst({ kind: "call", fn: "exec", args: [] })).toThrow(AstShapeError);
  });
  it("rejects a disallowed operator", () => {
    expect(() => assertValidAst({ kind: "binop", op: "^", left: { kind: "num", value: 1 }, right: { kind: "num", value: 2 } })).toThrow(AstShapeError);
  });
  it("rejects a non-finite numeric literal", () => {
    expect(() => assertValidAst({ kind: "num", value: Infinity })).toThrow(AstShapeError);
  });
  it("rejects an unknown node kind", () => {
    expect(() => assertValidAst({ kind: "lambda" })).toThrow(AstShapeError);
  });
  it("rejects excessive nesting", () => {
    let node: AstNode = { kind: "num", value: 1 };
    for (let i = 0; i < 40; i++) node = { kind: "unary", op: "-", arg: node };
    expect(() => assertValidAst(node)).toThrow(AstShapeError);
  });
});

describe("collectRefs / renameRef", () => {
  const ast: AstNode = {
    kind: "call",
    fn: "sum",
    args: [{ kind: "ref", refName: "x" }, { kind: "binop", op: "+", left: { kind: "ref", refName: "x" }, right: { kind: "ref", refName: "y" } }],
  };
  it("collects each ref once", () => {
    expect(collectRefs(ast)).toEqual(["x", "y"]);
  });
  it("renames every occurrence, leaving the input untouched", () => {
    const renamed = renameRef(ast, "x", "x_actual");
    expect(collectRefs(renamed)).toEqual(["x_actual", "y"]);
    expect(collectRefs(ast)).toEqual(["x", "y"]); // original unchanged (pure)
  });
});
