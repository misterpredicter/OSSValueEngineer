/**
 * Reference resolution. Within a card calculation, a `ref` resolves in this order
 * (blueprint §B.4):
 *   1. local `CalcInput.refName`
 *   2. local `Subtotal.refName`
 *   3. workspace `GlobalInput.name`
 *
 * A name present in MORE THAN ONE of those scopes is AMBIGUOUS → hard error (we never silently
 * prefer one). A name present in NONE is unknown → hard error. This module is pure lookup; the
 * dependency graph and evaluation live in graph.ts / evaluate.ts.
 */

import { FormulaError } from "./errors";

export type RefKind = "input" | "subtotal" | "total" | "global";

export interface RefIndex {
  /** CalcInput.refName values local to the calc. */
  inputs: ReadonlySet<string>;
  /** Subtotal.refName values local to the calc. */
  subtotals: ReadonlySet<string>;
  /** Total.refName values local to the calc (referable by linked calcs / other totals). */
  totals: ReadonlySet<string>;
  /** GlobalInput.name values in the workspace. */
  globals: ReadonlySet<string>;
}

export function buildRefIndex(parts: {
  inputs?: Iterable<string>;
  subtotals?: Iterable<string>;
  totals?: Iterable<string>;
  globals?: Iterable<string>;
}): RefIndex {
  return {
    inputs: new Set(parts.inputs ?? []),
    subtotals: new Set(parts.subtotals ?? []),
    totals: new Set(parts.totals ?? []),
    globals: new Set(parts.globals ?? []),
  };
}

export interface ResolvedRef {
  refName: string;
  kind: RefKind;
}

/**
 * Resolve one ref against the index. Throws `ambiguous_ref` if it matches >1 scope,
 * `unknown_ref` if it matches none. Resolution order (input → subtotal → total → global) only
 * matters for the KIND label; ambiguity across scopes is always an error regardless of order.
 */
export function resolveRef(refName: string, index: RefIndex): ResolvedRef {
  const matches: RefKind[] = [];
  if (index.inputs.has(refName)) matches.push("input");
  if (index.subtotals.has(refName)) matches.push("subtotal");
  if (index.totals.has(refName)) matches.push("total");
  if (index.globals.has(refName)) matches.push("global");

  if (matches.length === 0) {
    throw new FormulaError("unknown_ref", `unknown reference '${refName}'`, { ref: refName });
  }
  if (matches.length > 1) {
    throw new FormulaError(
      "ambiguous_ref",
      `reference '${refName}' is ambiguous — it matches ${matches.join(", ")}`,
      { ref: refName },
    );
  }
  return { refName, kind: matches[0]! };
}
