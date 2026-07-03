/**
 * Recursive-descent parser: `parse(source) → Ast`. AUTHORING ONLY.
 *
 * Grammar (standard precedence, left-associative):
 *   expr   := term (("+" | "-") term)*
 *   term   := unary (("*" | "/" | "%") unary)*
 *   unary  := "-" unary | primary
 *   primary:= number | bracketRef | ident | ident "(" args ")" | "(" expr ")"
 *   args   := (expr ("," expr)*)?
 *
 * The parser produces `call` nodes for any `ident(...)`; the ALLOWLIST + arity are enforced in
 * `validate.ts`, not here (so a friendly "unknown function" error is a validation concern). It
 * also enforces the structural depth cap while building, so a pathological source can't blow
 * the stack.
 */

import { FormulaError } from "./errors";
import { MAX_DEPTH, MAX_NODES, type AllowedFn, type AstNode, type BinOp } from "./ast";
import { tokenize, type Token } from "./tokenizer";

class Parser {
  private readonly tokens: Token[];
  private pos = 0;
  private nodes = 0;

  constructor(tokens: Token[]) {
    this.tokens = tokens;
  }

  private peek(): Token | undefined {
    return this.tokens[this.pos];
  }
  private next(): Token {
    const t = this.tokens[this.pos];
    if (!t) throw new FormulaError("parse", "unexpected end of input");
    this.pos++;
    return t;
  }
  private count(): void {
    if (++this.nodes > MAX_NODES) throw new FormulaError("nodes_exceeded", `formula exceeds ${MAX_NODES} nodes`);
  }
  private guardDepth(depth: number): void {
    if (depth > MAX_DEPTH) throw new FormulaError("depth_exceeded", `formula exceeds max depth ${MAX_DEPTH}`);
  }

  parse(): AstNode {
    const ast = this.expr(1);
    if (this.pos !== this.tokens.length) {
      const t = this.peek();
      throw new FormulaError("parse", `unexpected token '${t?.value ?? "?"}' at position ${t?.pos ?? -1}`);
    }
    return ast;
  }

  private expr(depth: number): AstNode {
    this.guardDepth(depth);
    let left = this.term(depth + 1);
    for (;;) {
      const t = this.peek();
      if (t?.type === "op" && (t.value === "+" || t.value === "-")) {
        this.next();
        this.count();
        const right = this.term(depth + 1);
        left = { kind: "binop", op: t.value as BinOp, left, right };
      } else {
        break;
      }
    }
    return left;
  }

  private term(depth: number): AstNode {
    this.guardDepth(depth);
    let left = this.unary(depth + 1);
    for (;;) {
      const t = this.peek();
      if (t?.type === "op" && (t.value === "*" || t.value === "/" || t.value === "%")) {
        this.next();
        this.count();
        const right = this.unary(depth + 1);
        left = { kind: "binop", op: t.value as BinOp, left, right };
      } else {
        break;
      }
    }
    return left;
  }

  private unary(depth: number): AstNode {
    this.guardDepth(depth);
    const t = this.peek();
    if (t?.type === "op" && t.value === "-") {
      this.next();
      this.count();
      return { kind: "unary", op: "-", arg: this.unary(depth + 1) };
    }
    if (t?.type === "op" && t.value === "+") {
      // unary plus is a no-op
      this.next();
      return this.unary(depth + 1);
    }
    return this.primary(depth + 1);
  }

  private primary(depth: number): AstNode {
    this.guardDepth(depth);
    const t = this.next();

    if (t.type === "number") {
      this.count();
      const value = Number(t.value);
      if (!Number.isFinite(value)) throw new FormulaError("parse", `invalid number literal '${t.value}'`);
      return { kind: "num", value };
    }

    if (t.type === "lbracket_ref") {
      this.count();
      return { kind: "ref", refName: t.value };
    }

    if (t.type === "lparen") {
      const inner = this.expr(depth + 1);
      const close = this.next();
      if (close.type !== "rparen") throw new FormulaError("parse", `expected ')' at position ${close.pos}`);
      return inner;
    }

    if (t.type === "ident") {
      const nextTok = this.peek();
      if (nextTok?.type === "lparen") {
        // function call
        this.next(); // consume (
        this.count();
        const args: AstNode[] = [];
        if (this.peek()?.type !== "rparen") {
          args.push(this.expr(depth + 1));
          while (this.peek()?.type === "comma") {
            this.next();
            args.push(this.expr(depth + 1));
          }
        }
        const close = this.next();
        if (close.type !== "rparen") throw new FormulaError("parse", `expected ')' to close ${t.value}(`);
        return { kind: "call", fn: t.value as AllowedFn, args };
      }
      // bare reference
      this.count();
      return { kind: "ref", refName: t.value };
    }

    throw new FormulaError("parse", `unexpected token '${t.value}' at position ${t.pos}`);
  }
}

/** Parse an authoring source string into an AST. Throws `FormulaError` on any malformed input. */
export function parse(source: string): AstNode {
  const trimmed = source.trim();
  if (trimmed.length === 0) throw new FormulaError("parse", "empty formula");
  const tokens = tokenize(trimmed);
  if (tokens.length === 0) throw new FormulaError("parse", "empty formula");
  return new Parser(tokens).parse();
}
