/**
 * Tree-walking evaluator. NEVER `eval`/`Function`/`vm`. Two entry points:
 *
 *   - `evaluate(ast, scope)` — evaluate a single AST against resolved ref values.
 *   - `evaluateCalc(spec, inputScope)` — evaluate a whole calc (inputs → subtotals → totals) in
 *     memoized topological order, so each derived value is computed exactly once.
 *
 * Guards (blueprint §B.4): op-count cap (deterministic; catches pow-bombs / pathological trees),
 * optional 50ms soft wall-clock timeout (only when an injected clock is supplied — off by
 * default to keep evaluation deterministic), divide-by-zero → typed error, NaN/Infinity → typed
 * error. Determinism: no clock/random/IO in the default path.
 */

import { FormulaError } from "./errors";
import { FN_ARITY, MAX_OPS, SOFT_TIMEOUT_MS, type AllowedFn, type AstNode } from "./ast";
import { buildGraph, type CalcGraphSpec } from "./graph";

/** Resolved ref values. A plain record, a Map, or a resolver function. */
export type RefScope =
  | Record<string, number>
  | ReadonlyMap<string, number>
  | ((refName: string) => number | undefined);

export interface EvalOptions {
  /** Optional monotonic time source (ms). When present, a soft wall-clock timeout is enforced. */
  now?: () => number;
  /** Override the op ceiling (defaults to MAX_OPS). */
  maxOps?: number;
  /** Override the soft timeout in ms (defaults to SOFT_TIMEOUT_MS); only used if `now` supplied. */
  timeoutMs?: number;
}

function readScope(scope: RefScope, refName: string): number | undefined {
  if (typeof scope === "function") return scope(refName);
  if (scope instanceof Map) return scope.get(refName);
  return (scope as Record<string, number>)[refName];
}

class EvalContext {
  ops = 0;
  private readonly maxOps: number;
  private readonly now?: () => number;
  private readonly deadline: number;

  constructor(opts?: EvalOptions) {
    this.maxOps = opts?.maxOps ?? MAX_OPS;
    this.now = opts?.now;
    this.deadline = this.now ? this.now() + (opts?.timeoutMs ?? SOFT_TIMEOUT_MS) : Number.POSITIVE_INFINITY;
  }

  tick(): void {
    if (++this.ops > this.maxOps) {
      throw new FormulaError("ops_exceeded", `evaluation exceeded ${this.maxOps} operations`);
    }
    // Check wall-clock only periodically and only if a clock was injected.
    if (this.now && (this.ops & 0x3ff) === 0 && this.now() > this.deadline) {
      throw new FormulaError("timeout", `evaluation exceeded ${SOFT_TIMEOUT_MS}ms soft timeout`);
    }
  }
}

function guardFinite(value: number, ctxMsg: string): number {
  if (Number.isNaN(value)) throw new FormulaError("non_finite", `${ctxMsg} produced NaN`);
  if (!Number.isFinite(value)) throw new FormulaError("non_finite", `${ctxMsg} produced a non-finite value`);
  return value;
}

function evalNode(node: AstNode, scope: RefScope, ctx: EvalContext): number {
  ctx.tick();
  switch (node.kind) {
    case "num":
      return guardFinite(node.value, "literal");

    case "ref": {
      const v = readScope(scope, node.refName);
      if (v === undefined) {
        throw new FormulaError("unresolved_scope", `no value for reference '${node.refName}'`, { ref: node.refName });
      }
      return guardFinite(v, `reference '${node.refName}'`);
    }

    case "unary": {
      const arg = evalNode(node.arg, scope, ctx);
      return guardFinite(-arg, "negation");
    }

    case "binop": {
      const left = evalNode(node.left, scope, ctx);
      const right = evalNode(node.right, scope, ctx);
      switch (node.op) {
        case "+":
          return guardFinite(left + right, "addition");
        case "-":
          return guardFinite(left - right, "subtraction");
        case "*":
          return guardFinite(left * right, "multiplication");
        case "/":
          if (right === 0) throw new FormulaError("divide_by_zero", "division by zero");
          return guardFinite(left / right, "division");
        case "%":
          if (right === 0) throw new FormulaError("divide_by_zero", "modulo by zero");
          return guardFinite(left % right, "modulo");
      }
      // exhaustive
      throw new FormulaError("shape", `unknown binop '${(node as { op: string }).op}'`);
    }

    case "call":
      return evalCall(node.fn, node.args, scope, ctx);
  }
}

function evalCall(fn: AllowedFn, argNodes: AstNode[], scope: RefScope, ctx: EvalContext): number {
  const arity = FN_ARITY[fn];
  if (arity === null) {
    if (argNodes.length < 1) throw new FormulaError("shape", `${fn}() requires at least one argument`);
  } else if (argNodes.length !== arity) {
    throw new FormulaError("shape", `${fn}() expects ${arity} arguments, got ${argNodes.length}`);
  }

  // `if` short-circuits so a false branch never evaluates (and can't error).
  if (fn === "if") {
    const cond = evalNode(argNodes[0]!, scope, ctx);
    return cond !== 0 ? evalNode(argNodes[1]!, scope, ctx) : evalNode(argNodes[2]!, scope, ctx);
  }

  const args = argNodes.map((a) => evalNode(a, scope, ctx));
  switch (fn) {
    case "min":
      return guardFinite(Math.min(...args), "min");
    case "max":
      return guardFinite(Math.max(...args), "max");
    case "abs":
      return guardFinite(Math.abs(args[0]!), "abs");
    case "round":
      // half away from zero, deterministic (Math.round rounds .5 toward +∞ — asymmetric).
      return guardFinite(Math.sign(args[0]!) * Math.round(Math.abs(args[0]!)), "round");
    case "sum":
      return guardFinite(args.reduce((s, v) => s + v, 0), "sum");
    case "avg":
      return guardFinite(args.reduce((s, v) => s + v, 0) / args.length, "avg");
    case "clamp": {
      const [x, lo, hi] = args as [number, number, number];
      if (lo > hi) throw new FormulaError("shape", "clamp(x, lo, hi) requires lo <= hi");
      return guardFinite(Math.min(Math.max(x, lo), hi), "clamp");
    }
    case "pow":
      return guardFinite(Math.pow(args[0]!, args[1]!), "pow");
    default:
      throw new FormulaError("shape", `disallowed function '${fn}'`);
  }
}

/** Evaluate a single AST against a resolved scope. */
export function evaluate(ast: AstNode, scope: RefScope, opts?: EvalOptions): number {
  return evalNode(ast, scope, new EvalContext(opts));
}

export interface CalcEvalResult {
  /** subtotal/total/linked refName → computed value. */
  derived: Record<string, number>;
  /** total refName → value (subset of derived), in the spec's total order. */
  totals: Record<string, number>;
}

/**
 * Evaluate an entire calc: leaf inputs come from `inputScope`; subtotals, totals and linked
 * inputs are computed in topological order with memoization (each derived node once). The
 * op-budget spans the whole calc so a fan-out bomb across nodes is still capped.
 */
export function evaluateCalc(spec: CalcGraphSpec, inputScope: RefScope, opts?: EvalOptions): CalcEvalResult {
  const graph = buildGraph(spec);
  const ctx = new EvalContext(opts);
  const memo = new Map<string, number>();

  const resolver = (refName: string): number | undefined => {
    if (memo.has(refName)) return memo.get(refName);
    // leaf input or global → from the supplied scope
    return readScope(inputScope, refName);
  };

  // topo order = dependencies before dependents
  for (const refName of graph.order) {
    const ast = graph.derived.get(refName)!;
    const value = evalNode(ast, resolver, ctx);
    memo.set(refName, value);
  }

  const derived: Record<string, number> = {};
  for (const [k, v] of memo) derived[k] = v;

  const totals: Record<string, number> = {};
  for (const t of spec.totals) {
    const v = memo.get(t.refName);
    if (v !== undefined) totals[t.refName] = v;
  }

  return { derived, totals };
}
