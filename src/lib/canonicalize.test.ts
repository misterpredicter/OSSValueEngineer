import { describe, it, expect } from "vitest";
import { canonicalize } from "./canonicalize";

describe("canonicalize", () => {
  it("is key-order invariant for objects", () => {
    const a = canonicalize({ b: 1, a: 2, c: { z: 3, y: 4 } });
    const b = canonicalize({ c: { y: 4, z: 3 }, a: 2, b: 1 });
    expect(a).toBe(b);
    expect(a).toBe('{"a":2,"b":1,"c":{"y":4,"z":3}}');
  });

  it("preserves array order (order is significant)", () => {
    expect(canonicalize([3, 1, 2])).toBe("[3,1,2]");
    expect(canonicalize([1, 2, 3])).not.toBe(canonicalize([3, 2, 1]));
  });

  it("drops undefined/function/symbol in objects, nulls them in arrays", () => {
    expect(canonicalize({ a: undefined, b: 1 })).toBe('{"b":1}');
    expect(canonicalize([undefined, 1])).toBe("[null,1]");
  });

  it("rejects non-finite numbers", () => {
    expect(() => canonicalize(Number.NaN)).toThrow(TypeError);
    expect(() => canonicalize({ x: Infinity })).toThrow(TypeError);
  });

  it("rejects circular references", () => {
    const obj: Record<string, unknown> = {};
    obj.self = obj;
    expect(() => canonicalize(obj)).toThrow(TypeError);
  });

  it("serializes primitives, dates, and bigints stably", () => {
    expect(canonicalize("x")).toBe('"x"');
    expect(canonicalize(true)).toBe("true");
    expect(canonicalize(null)).toBe("null");
    expect(canonicalize(10n)).toBe('"10"');
    expect(canonicalize(new Date(Date.UTC(2026, 0, 1)))).toBe('"2026-01-01T00:00:00.000Z"');
  });
});
