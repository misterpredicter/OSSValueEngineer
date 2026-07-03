/**
 * Injectable clock. Domain logic must NEVER call Date.now() directly (ESLint enforces this);
 * it receives a Clock so tests and the deterministic seed can pin time.
 */

export interface Clock {
  /** Current instant as epoch milliseconds. */
  now(): number;
  /** Current instant as a Date. */
  date(): Date;
}

/** Real wall-clock. Use only at the composition root / request boundary, not in pure domain code. */
export const systemClock: Clock = {
  // eslint-disable-next-line no-restricted-properties -- this IS the sanctioned wall-clock seam
  now: () => Date.now(),
  date: () => new Date(),
};

/**
 * Deterministic clock for tests and seeds. Starts at `startMs` (or a fixed default),
 * and can be advanced manually.
 */
export function fixedClock(startMs: number = Date.UTC(2026, 0, 1, 0, 0, 0)): Clock & {
  advance(ms: number): void;
  set(ms: number): void;
} {
  let current = startMs;
  return {
    now: () => current,
    date: () => new Date(current),
    advance: (ms: number) => {
      current += ms;
    },
    set: (ms: number) => {
      current = ms;
    },
  };
}
