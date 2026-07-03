/**
 * Validation: the gate every formula passes before it is stored or evaluated. Layers:
 *   1. structural — allowed node kinds, allowed operators, ALLOWLISTED functions + arity.
 *   2. resource   — depth ≤ 32, nodes ≤ 512 (blueprint §B.4).
 *   3. references — each ref resolves in exactly one scope (input/subtotal/total/global); a name
 *      matching none is unknown, a name matching many is ambiguous, a name flagged foreign is a
 *      cross-object/cross-tenant reference — all hard errors.
 *   4. graph      — for a whole calc: build the dependency graph and reject cycles (with path).
 *   5. distribution — sibling `distributionPct` values must sum to 1.0 ± 1e-4.
 *
 * Pure TS. No evaluation happens here.
 */

import { FormulaError } from "./errors";
import {
  ALLOWED_BINOPS,
  ALLOWED_FNS,
  FN_ARITY,
  MAX_DEPTH,
  MAX_NODES,
  type AllowedFn,
  type AstNode,
} from "./ast";
import { buildRefIndex, resolveRef, type RefIndex } from "./refs";
import { buildGraph, type CalcGraphSpec, type DerivedNode } from "./graph";

export interface ValidateAstOptions {
  /** Resolve refs against this index (unknown/ambiguous → error). Omit to skip ref checks. */
  index?: RefIndex;
  /** Names that, if referenced, are cross-object/cross-tenant → hard error. */
  foreignRefs?: ReadonlySet<string>;
}

/**
 * Structurally validate a single AST (kinds/ops/fns/arity + depth/node caps) and, if an index
 * is supplied, resolve every reference. Throws `FormulaError` on the first breach; returns the
 * node typed as `AstNode` on success.
 */
export function validateAst(node: unknown, opts: ValidateAstOptions = {}): AstNode {
  let nodes = 0;
  const walk = (value: unknown, depth: number): void => {
    if (depth > MAX_DEPTH) throw new FormulaError("depth_exceeded", `AST depth exceeds ${MAX_DEPTH}`);
    if (++nodes > MAX_NODES) throw new FormulaError("nodes_exceeded", `AST node count exceeds ${MAX_NODES}`);
    if (typeof value !== "object" || value === null) throw new FormulaError("shape", "AST node must be an object");
    const kind = (value as { kind?: unknown }).kind;
    switch (kind) {
      case "num": {
        const v = (value as { value?: unknown }).value;
        if (typeof v !== "number" || !Number.isFinite(v)) {
          throw new FormulaError("shape", "num.value must be a finite number");
        }
        return;
      }
      case "ref": {
        const r = (value as { refName?: unknown }).refName;
        if (typeof r !== "string" || r.length === 0) {
          throw new FormulaError("shape", "ref.refName must be a non-empty string");
        }
        if (opts.foreignRefs?.has(r)) {
          throw new FormulaError("cross_object_ref", `reference '${r}' points outside this calculation`, { ref: r });
        }
        if (opts.index) resolveRef(r, opts.index);
        return;
      }
      case "binop": {
        const op = (value as { op?: unknown }).op;
        if (typeof op !== "string" || !ALLOWED_BINOPS.has(op)) {
          throw new FormulaError("shape", `binop.op not allowed: ${String(op)}`);
        }
        walk((value as { left?: unknown }).left, depth + 1);
        walk((value as { right?: unknown }).right, depth + 1);
        return;
      }
      case "unary": {
        const op = (value as { op?: unknown }).op;
        if (op !== "-") throw new FormulaError("shape", `unary.op not allowed: ${String(op)}`);
        walk((value as { arg?: unknown }).arg, depth + 1);
        return;
      }
      case "call": {
        const fn = (value as { fn?: unknown }).fn;
        if (typeof fn !== "string" || !ALLOWED_FNS.has(fn as AllowedFn)) {
          throw new FormulaError("shape", `call.fn not allowed: ${String(fn)}`);
        }
        const args = (value as { args?: unknown }).args;
        if (!Array.isArray(args)) throw new FormulaError("shape", "call.args must be an array");
        const arity = FN_ARITY[fn as AllowedFn];
        if (arity === null) {
          if (args.length < 1) throw new FormulaError("shape", `${fn}() requires at least one argument`);
        } else if (args.length !== arity) {
          throw new FormulaError("shape", `${fn}() expects ${arity} arguments, got ${args.length}`);
        }
        for (const a of args) walk(a, depth + 1);
        return;
      }
      default:
        throw new FormulaError("shape", `unknown AST node kind: ${String(kind)}`);
    }
  };
  walk(node, 1);
  return node as AstNode;
}

// ── whole-calc validation ────────────────────────────────────────────

export interface ValidateCalcSpec {
  inputRefs: string[];
  subtotals: DerivedNode[];
  totals: DerivedNode[];
  linkedInputs?: { refName: string; fromRefName: string }[];
  /** GlobalInput names visible to this calc (referable by name). */
  globalNames?: string[];
  /** Optional sibling distribution groups; each group's percentages must sum to 1.0 ± tol. */
  distributionGroups?: number[][];
}

export interface ValidatedCalc {
  index: RefIndex;
  /** Topological evaluation order (dependencies first). */
  order: string[];
}

/**
 * Validate an entire calc: every subtotal/total AST is structurally valid and every ref
 * resolves; the dependency graph is acyclic; distribution groups sum to 1.0. Throws on any
 * breach; returns the resolved index + topo order on success.
 */
export function validateCalc(spec: ValidateCalcSpec): ValidatedCalc {
  const index = buildRefIndex({
    inputs: spec.inputRefs,
    subtotals: spec.subtotals.map((s) => s.refName),
    totals: spec.totals.map((t) => t.refName),
    globals: spec.globalNames ?? [],
  });

  // structural + reference validation of every derived AST
  for (const s of spec.subtotals) validateAst(s.ast, { index });
  for (const t of spec.totals) validateAst(t.ast, { index });

  // cycle detection over the unified graph
  const graphSpec: CalcGraphSpec = {
    inputRefs: spec.inputRefs,
    subtotals: spec.subtotals,
    totals: spec.totals,
    linkedInputs: spec.linkedInputs,
  };
  const graph = buildGraph(graphSpec);

  // distribution sums
  for (const group of spec.distributionGroups ?? []) assertDistribution(group);

  return { index, order: graph.order };
}

/**
 * Assert a set of sibling distribution percentages sums to 1.0 within `tol`. Percentages are
 * fractions (0.25 = 25%). Throws `FormulaError('distribution', …)` otherwise.
 */
export function assertDistribution(pcts: readonly number[], tol = 1e-4): void {
  let sum = 0;
  for (const p of pcts) {
    if (!Number.isFinite(p)) throw new FormulaError("distribution", "distribution percentage is not finite");
    sum += p;
  }
  if (Math.abs(sum - 1) > tol) {
    throw new FormulaError("distribution", `distribution percentages sum to ${sum}, expected 1.0 ± ${tol}`);
  }
}
