/**
 * Formula AST — canonical node types + shared constants for the CA4 engine.
 *
 * The stored form of every formula is the AST (`Json`); display strings are DERIVED via
 * `render()` and are never re-parsed at evaluation time (blueprint C2/§B.4). A separate
 * `parse()` exists for AUTHORING (user types → parse → validate → store AST). Pure TS: no
 * framework imports, no `eval`/`Function`/`vm`.
 *
 * This shape matches `src/server/services/astShape.ts` exactly (CA3's cheap structural gate),
 * so the two agree byte-for-byte on the persisted JSON.
 */

export type BinOp = "+" | "-" | "*" | "/" | "%";
export type AllowedFn = "min" | "max" | "round" | "abs" | "sum" | "avg" | "if" | "clamp" | "pow";

export type AstNode =
  | { kind: "num"; value: number }
  | { kind: "ref"; refName: string }
  | { kind: "binop"; op: BinOp; left: AstNode; right: AstNode }
  | { kind: "unary"; op: "-"; arg: AstNode }
  | { kind: "call"; fn: AllowedFn; args: AstNode[] };

/** Alias used across the engine and services. */
export type Ast = AstNode;

export const ALLOWED_FNS: ReadonlySet<AllowedFn> = new Set<AllowedFn>([
  "min",
  "max",
  "round",
  "abs",
  "sum",
  "avg",
  "if",
  "clamp",
  "pow",
]);
export const ALLOWED_BINOPS: ReadonlySet<string> = new Set(["+", "-", "*", "/", "%"]);

/** Expected arity per function; `null` = variadic (>= 1 arg). */
export const FN_ARITY: Record<AllowedFn, number | null> = {
  min: null,
  max: null,
  sum: null,
  avg: null,
  abs: 1,
  round: 1,
  pow: 2,
  if: 3,
  clamp: 3,
};

// ── resource caps (blueprint §B.4) ───────────────────────────────────
export const MAX_DEPTH = 32;
export const MAX_NODES = 512;
/** Hard, deterministic op ceiling for a single evaluation (guards pow-bombs / pathological trees). */
export const MAX_OPS = 100_000;
/** Soft wall-clock ceiling; only checked when an injected clock is supplied (determinism default = off). */
export const SOFT_TIMEOUT_MS = 50;

// ── structural type guards (no validation of refs/allowlist — see validate.ts) ──
export function isAstNode(v: unknown): v is AstNode {
  return typeof v === "object" && v !== null && typeof (v as { kind?: unknown }).kind === "string";
}

/** Count nodes in a tree (used for node-cap enforcement). */
export function nodeCount(node: AstNode): number {
  switch (node.kind) {
    case "num":
    case "ref":
      return 1;
    case "unary":
      return 1 + nodeCount(node.arg);
    case "binop":
      return 1 + nodeCount(node.left) + nodeCount(node.right);
    case "call":
      return 1 + node.args.reduce((s, a) => s + nodeCount(a), 0);
  }
}

/** Max nesting depth of a tree. */
export function depth(node: AstNode): number {
  switch (node.kind) {
    case "num":
    case "ref":
      return 1;
    case "unary":
      return 1 + depth(node.arg);
    case "binop":
      return 1 + Math.max(depth(node.left), depth(node.right));
    case "call":
      return 1 + node.args.reduce((m, a) => Math.max(m, depth(a)), 0);
  }
}

/** Collect every `refName` referenced anywhere in the tree (deduped, stable first-seen order). */
export function collectRefs(node: AstNode, acc: string[] = []): string[] {
  switch (node.kind) {
    case "num":
      break;
    case "ref":
      if (!acc.includes(node.refName)) acc.push(node.refName);
      break;
    case "unary":
      collectRefs(node.arg, acc);
      break;
    case "binop":
      collectRefs(node.left, acc);
      collectRefs(node.right, acc);
      break;
    case "call":
      for (const a of node.args) collectRefs(a, acc);
      break;
  }
  return acc;
}
