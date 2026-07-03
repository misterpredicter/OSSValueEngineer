import { describe, it, expect } from "vitest";
import { parse } from "./parser";
import { FormulaError } from "./errors";
import type { AstNode } from "./ast";

const num = (value: number): AstNode => ({ kind: "num", value });
const ref = (refName: string): AstNode => ({ kind: "ref", refName });
const bin = (op: "+" | "-" | "*" | "/" | "%", left: AstNode, right: AstNode): AstNode => ({ kind: "binop", op, left, right });
const neg = (arg: AstNode): AstNode => ({ kind: "unary", op: "-", arg });

// ── golden AST corpus: source → expected tree ────────────────────────
const CORPUS: { src: string; ast: AstNode }[] = [
  { src: "1 + 2", ast: bin("+", num(1), num(2)) },
  { src: "2 * 3 + 4", ast: bin("+", bin("*", num(2), num(3)), num(4)) },
  { src: "2 + 3 * 4", ast: bin("+", num(2), bin("*", num(3), num(4))) },
  { src: "(2 + 3) * 4", ast: bin("*", bin("+", num(2), num(3)), num(4)) },
  { src: "10 - 4 - 3", ast: bin("-", bin("-", num(10), num(4)), num(3)) }, // left-assoc
  { src: "10 % 3", ast: bin("%", num(10), num(3)) },
  { src: "-x", ast: neg(ref("x")) },
  { src: "-a * b", ast: bin("*", neg(ref("a")), ref("b")) },
  { src: "a / b", ast: bin("/", ref("a"), ref("b")) },
  { src: "3.5e2", ast: num(350) },
  { src: "min(a, b, c)", ast: { kind: "call", fn: "min", args: [ref("a"), ref("b"), ref("c")] } },
  { src: "round(hours * rate)", ast: { kind: "call", fn: "round", args: [bin("*", ref("hours"), ref("rate"))] } },
  { src: "if(a, b, c)", ast: { kind: "call", fn: "if", args: [ref("a"), ref("b"), ref("c")] } },
  { src: "[Fully-loaded hourly cost] * 2", ast: bin("*", ref("Fully-loaded hourly cost"), num(2)) },
];

describe("parse — golden AST corpus", () => {
  for (const { src, ast } of CORPUS) {
    it(`parses ${JSON.stringify(src)}`, () => {
      expect(parse(src)).toEqual(ast);
    });
  }
});

describe("parse — errors", () => {
  it("rejects empty source", () => {
    expect(() => parse("   ")).toThrow(FormulaError);
  });
  it("rejects unbalanced parens", () => {
    expect(() => parse("(1 + 2")).toThrow(FormulaError);
  });
  it("rejects unterminated bracket ref", () => {
    expect(() => parse("[unterminated")).toThrow(FormulaError);
  });
  it("rejects a dangling operator", () => {
    expect(() => parse("1 +")).toThrow(FormulaError);
  });
  it("rejects unexpected trailing tokens", () => {
    expect(() => parse("1 2")).toThrow(FormulaError);
  });
  it("rejects deep nesting past the depth cap without hanging", () => {
    const deep = "(".repeat(40) + "1" + ")".repeat(40);
    let err: unknown;
    try {
      parse(deep);
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(FormulaError);
    expect((err as FormulaError).code).toBe("depth_exceeded");
  });
});
