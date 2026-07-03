import { describe, it, expect } from "vitest";
import { parse } from "./parser";
import { render, renderPlainLanguage } from "./render";
import { evaluate } from "./evaluate";

describe("render — AST → source", () => {
  const cases: { src: string; out: string }[] = [
    { src: "1 + 2", out: "1 + 2" },
    { src: "2 + 3 * 4", out: "2 + 3 * 4" },
    { src: "(2 + 3) * 4", out: "(2 + 3) * 4" },
    { src: "10 - 4 - 3", out: "10 - 4 - 3" },
    { src: "a / b * c", out: "a / b * c" },
    { src: "min(a, b, c)", out: "min(a, b, c)" },
    { src: "[Fully-loaded hourly cost] * 2", out: "[Fully-loaded hourly cost] * 2" },
  ];
  for (const { src, out } of cases) {
    it(`renders ${JSON.stringify(src)}`, () => {
      expect(render(parse(src))).toBe(out);
    });
  }

  it("round-trips: render(parse(x)) re-parses to an equal AST", () => {
    for (const { src } of cases) {
      const ast = parse(src);
      expect(parse(render(ast))).toEqual(ast);
    }
  });

  it("preserves semantics under re-parse for a nested expression", () => {
    const ast = parse("(a + b) * c - d / 2");
    const scope = { a: 1, b: 2, c: 3, d: 8 };
    expect(evaluate(parse(render(ast)), scope)).toBe(evaluate(ast, scope));
  });
});

describe("renderPlainLanguage — value trail", () => {
  it("uses labels and values from the scope", () => {
    const ast = parse("hours * rate");
    const trail = renderPlainLanguage(ast, {
      hours: { label: "Hours saved", value: 400 },
      rate: { label: "Hourly cost", value: 50 },
    });
    expect(trail).toBe("Hours saved (400) times Hourly cost (50)");
  });

  it("falls back to the refName when unlabeled", () => {
    expect(renderPlainLanguage(parse("a + b"))).toBe("a plus b");
  });

  it("reads functions as words", () => {
    expect(renderPlainLanguage(parse("max(a, b)"))).toBe("the greater of (a, b)");
    expect(renderPlainLanguage(parse("round(x)"))).toBe("x rounded");
    expect(renderPlainLanguage(parse("if(a, b, c)"))).toBe("if a then b otherwise c");
  });
});
