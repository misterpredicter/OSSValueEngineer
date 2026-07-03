/**
 * Money helpers. All money in OpenValue is stored as integer minor units (e.g. cents).
 * These helpers are pure and deterministic — no locale-dependent rounding drift in the
 * domain layer. Display formatting uses Intl only at the serializer boundary.
 */

/** Minor units per major unit for a currency. Extend as needed; default 2 (cents). */
const MINOR_EXPONENT: Record<string, number> = {
  USD: 2,
  EUR: 2,
  GBP: 2,
  JPY: 0,
  KWD: 3,
};

export function minorExponent(currency: string): number {
  return MINOR_EXPONENT[currency.toUpperCase()] ?? 2;
}

/** Convert a major-unit amount (e.g. dollars) to integer minor units. Half-up rounding. */
export function toMinor(amountMajor: number, currency = "USD"): number {
  if (!Number.isFinite(amountMajor)) {
    throw new RangeError(`toMinor: amount is not finite: ${amountMajor}`);
  }
  const factor = 10 ** minorExponent(currency);
  // Round half away from zero for symmetric, deterministic behavior.
  const scaled = amountMajor * factor;
  const rounded =
    scaled >= 0 ? Math.floor(scaled + 0.5) : Math.ceil(scaled - 0.5);
  return rounded;
}

/** Convert integer minor units back to a major-unit number. */
export function fromMinor(amountMinor: number, currency = "USD"): number {
  if (!Number.isInteger(amountMinor)) {
    throw new RangeError(`fromMinor: expected integer minor units: ${amountMinor}`);
  }
  const factor = 10 ** minorExponent(currency);
  return amountMinor / factor;
}

/** Format integer minor units as a currency string. Serializer-only; not for domain logic. */
export function formatMoney(
  amountMinor: number,
  currency = "USD",
  locale = "en-US",
): string {
  const value = fromMinor(amountMinor, currency);
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency: currency.toUpperCase(),
    minimumFractionDigits: minorExponent(currency),
    maximumFractionDigits: minorExponent(currency),
  }).format(value);
}

/** Sum a list of minor-unit amounts, guarding against float contamination. */
export function sumMinor(amounts: readonly number[]): number {
  let total = 0;
  for (const a of amounts) {
    if (!Number.isInteger(a)) {
      throw new RangeError(`sumMinor: non-integer minor unit: ${a}`);
    }
    total += a;
  }
  return total;
}
