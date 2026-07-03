/**
 * Server-side field redaction (CA2). Reads run `can()` then this redacting serializer — sensitive
 * fields are STRIPPED from the payload server-side (never hidden with CSS) before they leave the
 * process. Two sensitivity classes:
 *   - `financial`: money/ROI/guardrail fields — withheld from `viewer` role and external `guest`.
 *   - `pii`: emails and personal identifiers — withheld from external `guest`.
 *
 * The default sensitivity map covers the domain's known sensitive columns; callers can extend it
 * per call. `guardrailFlag` is always financial, reinforcing R6 (never leaks to an external DTO).
 */

import type { AuthContext } from "./types";

export type Sensitivity = "financial" | "pii";

/** Field-name → sensitivity class. Name-based so it applies uniformly across serialized rows. */
export const DEFAULT_SENSITIVITY: Record<string, Sensitivity> = {
  // financial
  annualBenefitMinor: "financial",
  annualInvestmentMinor: "financial",
  valueMinor: "financial",
  amountMinor: "financial",
  annualRevenueMinor: "financial",
  realizedToDateMinor: "financial",
  estimatedToDateMinor: "financial",
  valueRealizedToDateMinor: "financial",
  roi: "financial",
  roiMultiple: "financial",
  paybackMonths: "financial",
  guardrailFlag: "financial",
  minRoi: "financial",
  maxRoi: "financial",
  // pii
  email: "pii",
  verifiedEmail: "pii",
  ownerName: "pii",
  authorLabel: "pii",
};

export interface RedactOptions {
  /** Extra/override sensitivity mappings for this serialization. */
  sensitivity?: Record<string, Sensitivity>;
  /** Force which classes to redact regardless of role (used for the external DTO builder). */
  redactClasses?: Sensitivity[];
}

/** Which sensitivity classes a context must have stripped. */
export function redactedClassesFor(ctx: AuthContext): Sensitivity[] {
  if (ctx.guest) return ["financial", "pii"]; // external guests never see money or PII
  if (ctx.orgRole === "viewer") return ["financial"];
  return [];
}

/**
 * Deep-redact `value` for `ctx`: any field whose name maps to a redacted sensitivity class is
 * removed from the output. Non-destructive (returns a new structure); arrays are mapped element-wise.
 */
export function redactForContext<T>(ctx: AuthContext, value: T, opts: RedactOptions = {}): T {
  const classes = new Set(opts.redactClasses ?? redactedClassesFor(ctx));
  if (classes.size === 0) return value;
  const map = { ...DEFAULT_SENSITIVITY, ...(opts.sensitivity ?? {}) };
  return walk(value, map, classes) as T;
}

function walk(value: unknown, map: Record<string, Sensitivity>, classes: Set<Sensitivity>): unknown {
  if (Array.isArray(value)) return value.map((v) => walk(v, map, classes));
  if (value === null || typeof value !== "object" || value instanceof Date) return value;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    const cls = map[k];
    if (cls && classes.has(cls)) continue; // strip the field entirely
    out[k] = walk(v, map, classes);
  }
  return out;
}
