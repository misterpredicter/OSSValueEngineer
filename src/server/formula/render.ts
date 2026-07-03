/**
 * Render an AST back to a human string. `render()` is the "formula bar for humans" — the stored
 * AST is the source of truth; the display string is always DERIVED, never re-parsed (blueprint
 * C2). `renderPlainLanguage()` produces the value-trail shown on hover: refs become their
 * display labels (and optionally their current values), functions read as words.
 *
 * Precedence is honored via minimal parenthesization so `render(parse(s))` is semantically
 * faithful and re-parseable.
 */

import type { AstNode, BinOp } from "./ast";

const PRECEDENCE: Record<BinOp, number> = { "+": 1, "-": 1, "*": 2, "/": 2, "%": 2 };

/** Whether `refName` is a bare identifier (else it needs bracket form in rendered source). */
function isBareIdent(refName: string): boolean {
  return /^[A-Za-z_][A-Za-z0-9_]*$/.test(refName);
}

function renderRef(refName: string): string {
  return isBareIdent(refName) ? refName : `[${refName}]`;
}

function fmtNum(value: number): string {
  // Avoid scientific notation for typical magnitudes; keep it exact for integers.
  return Number.isInteger(value) ? String(value) : String(value);
}

/** Render an AST to a re-parseable formula string with minimal parentheses. */
export function render(node: AstNode): string {
  const walk = (n: AstNode, parentPrec: number): string => {
    switch (n.kind) {
      case "num":
        return fmtNum(n.value);
      case "ref":
        return renderRef(n.refName);
      case "unary":
        return `-${walk(n.arg, 3)}`;
      case "binop": {
        const prec = PRECEDENCE[n.op];
        const inner = `${walk(n.left, prec)} ${n.op} ${walk(n.right, prec + 1)}`;
        return prec < parentPrec ? `(${inner})` : inner;
      }
      case "call":
        return `${n.fn}(${n.args.map((a) => walk(a, 0)).join(", ")})`;
    }
  };
  return walk(node, 0);
}

// ── plain-language trail ─────────────────────────────────────────────

export interface PlainRef {
  /** Human label to show instead of the raw refName. */
  label?: string;
  /** Current resolved value (rendered in parentheses if provided). */
  value?: number;
}
export type PlainScope = Record<string, PlainRef> | ((refName: string) => PlainRef | undefined);

function readPlain(scope: PlainScope | undefined, refName: string): PlainRef | undefined {
  if (!scope) return undefined;
  if (typeof scope === "function") return scope(refName);
  return scope[refName];
}

const OP_WORDS: Record<BinOp, string> = {
  "+": "plus",
  "-": "minus",
  "*": "times",
  "/": "divided by",
  "%": "modulo",
};

const FN_PHRASE: Record<string, (args: string[]) => string> = {
  min: (a) => `the smaller of (${a.join(", ")})`,
  max: (a) => `the greater of (${a.join(", ")})`,
  sum: (a) => `the sum of (${a.join(", ")})`,
  avg: (a) => `the average of (${a.join(", ")})`,
  abs: (a) => `the absolute value of ${a[0]}`,
  round: (a) => `${a[0]} rounded`,
  pow: (a) => `${a[0]} to the power of ${a[1]}`,
  clamp: (a) => `${a[0]} clamped between ${a[1]} and ${a[2]}`,
  if: (a) => `if ${a[0]} then ${a[1]} otherwise ${a[2]}`,
};

/**
 * Render a readable value-trail. Refs render as their label (falling back to the refName),
 * optionally annotated with the current value in parentheses. Operators read as words.
 */
export function renderPlainLanguage(node: AstNode, scope?: PlainScope): string {
  const walk = (n: AstNode, parentPrec: number): string => {
    switch (n.kind) {
      case "num":
        return fmtNum(n.value);
      case "ref": {
        const info = readPlain(scope, n.refName);
        const label = info?.label ?? n.refName;
        return info?.value !== undefined ? `${label} (${fmtNum(info.value)})` : label;
      }
      case "unary":
        return `negative ${walk(n.arg, 3)}`;
      case "binop": {
        const prec = PRECEDENCE[n.op];
        const inner = `${walk(n.left, prec)} ${OP_WORDS[n.op]} ${walk(n.right, prec + 1)}`;
        return prec < parentPrec ? `(${inner})` : inner;
      }
      case "call": {
        const args = n.args.map((a) => walk(a, 0));
        const phrase = FN_PHRASE[n.fn];
        return phrase ? phrase(args) : `${n.fn}(${args.join(", ")})`;
      }
    }
  };
  return walk(node, 0);
}
