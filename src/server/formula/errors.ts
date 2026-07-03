/**
 * Typed formula-engine errors. Every failure the engine can raise is one of these — callers
 * (services, agent, UI) pattern-match on `.code` rather than parsing messages. No secrets or
 * tenant data ever appear in a message.
 */

export type FormulaErrorCode =
  | "parse" // authoring source is not well-formed
  | "shape" // AST is structurally invalid (bad kind/op/fn/arity)
  | "unknown_ref" // a ref resolves to nothing in any scope
  | "ambiguous_ref" // a ref matches more than one scope (input/subtotal/global)
  | "cross_object_ref" // a ref names something outside the calc's own scope
  | "cycle" // dependency graph has a back edge
  | "depth_exceeded"
  | "nodes_exceeded"
  | "ops_exceeded"
  | "timeout"
  | "divide_by_zero"
  | "non_finite" // NaN / Infinity produced or supplied
  | "unresolved_scope" // a ref has no value at evaluation time
  | "distribution"; // sibling distribution percentages do not sum to 1.0

export class FormulaError extends Error {
  readonly code: FormulaErrorCode;
  /** For cycle errors: the ref path that forms the loop, e.g. ["a","b","a"]. */
  readonly cyclePath?: string[];
  /** The offending ref/name where relevant. */
  readonly ref?: string;

  constructor(code: FormulaErrorCode, message: string, extra?: { cyclePath?: string[]; ref?: string }) {
    super(message);
    this.name = "FormulaError";
    this.code = code;
    if (extra?.cyclePath) this.cyclePath = extra.cyclePath;
    if (extra?.ref) this.ref = extra.ref;
  }
}

export function isFormulaError(e: unknown): e is FormulaError {
  return e instanceof FormulaError;
}
