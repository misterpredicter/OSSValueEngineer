import { describe, it, expect } from "vitest";
import { seededIdGen, systemIdGen } from "./ids";
import { fixedClock, systemClock } from "./clock";

describe("seededIdGen", () => {
  it("is deterministic across runs with the same seed", () => {
    const a = seededIdGen("northwind");
    const b = seededIdGen("northwind");
    const idsA = [a.next(), a.next(), a.next()];
    const idsB = [b.next(), b.next(), b.next()];
    expect(idsA).toEqual(idsB);
  });

  it("emits distinct ids within a run and differs by seed", () => {
    const g = seededIdGen("x");
    const set = new Set([g.next(), g.next(), g.next(), g.next()]);
    expect(set.size).toBe(4);
    expect(seededIdGen("x").next()).not.toBe(seededIdGen("y").next());
  });

  it("produces cuid-shaped ids", () => {
    expect(seededIdGen("s").next()).toMatch(/^c[0-9a-f]{24}$/);
  });

  it("systemIdGen returns unique uuids", () => {
    expect(systemIdGen.next()).not.toBe(systemIdGen.next());
  });
});

describe("fixedClock", () => {
  it("pins and advances time deterministically", () => {
    const clock = fixedClock(Date.UTC(2026, 0, 1));
    expect(clock.now()).toBe(Date.UTC(2026, 0, 1));
    clock.advance(1000);
    expect(clock.now()).toBe(Date.UTC(2026, 0, 1) + 1000);
    clock.set(0);
    expect(clock.date().toISOString()).toBe("1970-01-01T00:00:00.000Z");
  });

  it("systemClock exposes a live wall-clock seam", () => {
    expect(typeof systemClock.now()).toBe("number");
    expect(systemClock.date()).toBeInstanceOf(Date);
  });
});
