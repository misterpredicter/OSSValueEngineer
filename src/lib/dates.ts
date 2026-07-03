/**
 * YYYY-MM month helpers for value-realization time series.
 * A "month key" is the canonical string form `YYYY-MM` (e.g. "2026-01").
 * All comparisons are string/number based — no Date arithmetic, no timezone drift.
 */

export type MonthKey = string; // branded conceptually as `${number}-${number}`

const MONTH_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;

export function isMonthKey(value: string): value is MonthKey {
  return MONTH_RE.test(value);
}

/** Parse a `YYYY-MM` key into { year, month } (month is 1-12). Throws on malformed input. */
export function parseMonth(key: string): { year: number; month: number } {
  const m = MONTH_RE.exec(key);
  if (!m) {
    throw new RangeError(`parseMonth: invalid month key: ${key}`);
  }
  return { year: Number(m[1]), month: Number(m[2]) };
}

/** Build a canonical `YYYY-MM` key from year and 1-12 month. */
export function formatMonth(year: number, month: number): MonthKey {
  if (!Number.isInteger(year) || year < 0 || year > 9999) {
    throw new RangeError(`formatMonth: invalid year: ${year}`);
  }
  if (!Number.isInteger(month) || month < 1 || month > 12) {
    throw new RangeError(`formatMonth: invalid month: ${month}`);
  }
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}`;
}

/** Convert a month key to an absolute month ordinal (year*12 + month) for comparison/math. */
function ordinal(key: string): number {
  const { year, month } = parseMonth(key);
  return year * 12 + (month - 1);
}

/** Compare two month keys: negative if a<b, 0 if equal, positive if a>b. */
export function compareMonth(a: string, b: string): number {
  return ordinal(a) - ordinal(b);
}

/** Add `n` months (may be negative) to a month key, returning a new key. */
export function addMonths(key: string, n: number): MonthKey {
  const total = ordinal(key) + n;
  if (total < 0) {
    throw new RangeError(`addMonths: result underflows year 0: ${key} + ${n}`);
  }
  const year = Math.floor(total / 12);
  const month = (total % 12) + 1;
  return formatMonth(year, month);
}

/** Inclusive range of month keys from `start` to `end`. Throws if start > end. */
export function monthRange(start: string, end: string): MonthKey[] {
  const span = ordinal(end) - ordinal(start);
  if (span < 0) {
    throw new RangeError(`monthRange: start ${start} is after end ${end}`);
  }
  const out: MonthKey[] = [];
  for (let i = 0; i <= span; i++) {
    out.push(addMonths(start, i));
  }
  return out;
}

/** Number of months from a to b (b - a). Negative if b precedes a. */
export function monthsBetween(a: string, b: string): number {
  return ordinal(b) - ordinal(a);
}
