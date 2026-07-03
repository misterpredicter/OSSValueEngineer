/**
 * Formula AST — SHAPE validation + pure structural helpers used by the service layer when it
 * persists template/instance calculations.
 *
 * SCOPE BOUNDARY (integration point for CA4): this module validates only that a stored AST is
 * *structurally* well-formed (allowed node kinds, allowed operators/functions, finite numeric
 * literals, bounded depth). It deliberately does NOT do reference resolution, existence
 * checks, cycle detection, or evaluation — that is CA4's engine (`src/server/formula/`). When
 * CA4 lands, calculationService should additionally call CA4's `validate()` before persisting;
 * this shape check remains the cheap first gate. The AST node shape here matches blueprint §B.4
 * exactly so the two agree.
 */

export type AstNode =
  | { kind: "num"; value: number }
  | { kind: "ref"; refName: string }
  | { kind: "binop"; op: "+" | "-" | "*" | "/" | "%"; left: AstNode; right: AstNode }
  | { kind: "unary"; op: "-"; arg: AstNode }
  | { kind: "call"; fn: AllowedFn; args: AstNode[] };

export type AllowedFn = "min" | "max" | "round" | "abs" | "sum" | "avg" | "if" | "clamp" | "pow";

const ALLOWED_FNS = new Set<string>(["min", "max", "round", "abs", "sum", "avg", "if", "clamp", "pow"]);
const ALLOWED_BINOPS = new Set<string>(["+", "-", "*", "/", "%"]);
const MAX_DEPTH = 32;
const MAX_NODES = 512;

export class AstShapeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AstShapeError";
  }
}

/**
 * Assert `value` is a structurally valid AST node tree. Throws `AstShapeError` on any breach.
 * Returns the value typed as `AstNode` on success (it is validated, not merely cast).
 */
export function assertValidAst(value: unknown): AstNode {
  let nodeCount = 0;
  const walk = (node: unknown, depth: number): void => {
    if (depth > MAX_DEPTH) throw new AstShapeError(`AST depth exceeds ${MAX_DEPTH}`);
    if (++nodeCount > MAX_NODES) throw new AstShapeError(`AST node count exceeds ${MAX_NODES}`);
    if (typeof node !== "object" || node === null) throw new AstShapeError("AST node must be an object");
    const kind = (node as { kind?: unknown }).kind;
    switch (kind) {
      case "num": {
        const v = (node as { value?: unknown }).value;
        if (typeof v !== "number" || !Number.isFinite(v)) throw new AstShapeError("num.value must be a finite number");
        return;
      }
      case "ref": {
        const r = (node as { refName?: unknown }).refName;
        if (typeof r !== "string" || r.length === 0) throw new AstShapeError("ref.refName must be a non-empty string");
        return;
      }
      case "binop": {
        const op = (node as { op?: unknown }).op;
        if (typeof op !== "string" || !ALLOWED_BINOPS.has(op)) throw new AstShapeError(`binop.op not allowed: ${String(op)}`);
        walk((node as { left?: unknown }).left, depth + 1);
        walk((node as { right?: unknown }).right, depth + 1);
        return;
      }
      case "unary": {
        const op = (node as { op?: unknown }).op;
        if (op !== "-") throw new AstShapeError(`unary.op not allowed: ${String(op)}`);
        walk((node as { arg?: unknown }).arg, depth + 1);
        return;
      }
      case "call": {
        const fn = (node as { fn?: unknown }).fn;
        if (typeof fn !== "string" || !ALLOWED_FNS.has(fn)) throw new AstShapeError(`call.fn not allowed: ${String(fn)}`);
        const args = (node as { args?: unknown }).args;
        if (!Array.isArray(args)) throw new AstShapeError("call.args must be an array");
        for (const a of args) walk(a, depth + 1);
        return;
      }
      default:
        throw new AstShapeError(`unknown AST node kind: ${String(kind)}`);
    }
  };
  walk(value, 1);
  return value as AstNode;
}

/** Collect every `refName` referenced anywhere in the tree (deduped, stable order). */
export function collectRefs(node: AstNode, acc: string[] = []): string[] {
  switch (node.kind) {
    case "num":
      break;
    case "ref":
      if (!acc.includes(node.refName)) acc.push(node.refName);
      break;
    case "binop":
      collectRefs(node.left, acc);
      collectRefs(node.right, acc);
      break;
    case "unary":
      collectRefs(node.arg, acc);
      break;
    case "call":
      for (const a of node.args) collectRefs(a, acc);
      break;
  }
  return acc;
}

/** Return a NEW AST with every `ref` to `from` repointed to `to`. Pure; input untouched. */
export function renameRef(node: AstNode, from: string, to: string): AstNode {
  switch (node.kind) {
    case "num":
      return { ...node };
    case "ref":
      return node.refName === from ? { kind: "ref", refName: to } : { ...node };
    case "binop":
      return { kind: "binop", op: node.op, left: renameRef(node.left, from, to), right: renameRef(node.right, from, to) };
    case "unary":
      return { kind: "unary", op: node.op, arg: renameRef(node.arg, from, to) };
    case "call":
      return { kind: "call", fn: node.fn, args: node.args.map((a) => renameRef(a, from, to)) };
  }
}
