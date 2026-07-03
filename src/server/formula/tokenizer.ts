/**
 * Tokenizer for the authoring grammar. Turns a formula source string into a flat token list.
 * Authoring-only: this never runs at evaluation time (the stored AST is evaluated directly).
 *
 * Identifiers: `[A-Za-z_][A-Za-z0-9_]*` (bare refs and function names). Refs whose name is not
 * a bare identifier (spaces, punctuation — e.g. a GlobalInput display name) use bracket form
 * `[Fully-loaded hourly cost]`. Numbers: integer or decimal, optional exponent.
 */

import { FormulaError } from "./errors";

export type TokenType =
  | "number"
  | "ident"
  | "op" // + - * / %
  | "lparen"
  | "rparen"
  | "comma"
  | "lbracket_ref"; // a bracketed ref, value = inner name

export interface Token {
  type: TokenType;
  value: string;
  pos: number;
}

const OP_CHARS = new Set(["+", "-", "*", "/", "%"]);

function isIdentStart(ch: string): boolean {
  return /[A-Za-z_]/.test(ch);
}
function isIdentPart(ch: string): boolean {
  return /[A-Za-z0-9_]/.test(ch);
}
function isDigit(ch: string): boolean {
  return ch >= "0" && ch <= "9";
}

export function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  const n = source.length;

  while (i < n) {
    const ch = source[i]!;

    // whitespace
    if (ch === " " || ch === "\t" || ch === "\n" || ch === "\r") {
      i++;
      continue;
    }

    if (ch === "(") {
      tokens.push({ type: "lparen", value: "(", pos: i });
      i++;
      continue;
    }
    if (ch === ")") {
      tokens.push({ type: "rparen", value: ")", pos: i });
      i++;
      continue;
    }
    if (ch === ",") {
      tokens.push({ type: "comma", value: ",", pos: i });
      i++;
      continue;
    }

    // bracketed ref: [ ... ]
    if (ch === "[") {
      const start = i;
      i++;
      let name = "";
      while (i < n && source[i] !== "]") {
        name += source[i];
        i++;
      }
      if (i >= n) throw new FormulaError("parse", `unterminated bracketed reference at position ${start}`);
      i++; // consume ]
      const trimmed = name.trim();
      if (trimmed.length === 0) throw new FormulaError("parse", `empty bracketed reference at position ${start}`);
      tokens.push({ type: "lbracket_ref", value: trimmed, pos: start });
      continue;
    }

    // operator
    if (OP_CHARS.has(ch)) {
      tokens.push({ type: "op", value: ch, pos: i });
      i++;
      continue;
    }

    // number
    if (isDigit(ch) || (ch === "." && isDigit(source[i + 1] ?? ""))) {
      const start = i;
      let raw = "";
      while (i < n && isDigit(source[i]!)) raw += source[i++];
      if (source[i] === ".") {
        raw += source[i++];
        while (i < n && isDigit(source[i]!)) raw += source[i++];
      }
      // exponent
      if (source[i] === "e" || source[i] === "E") {
        let j = i + 1;
        let exp = source[i]!;
        if (source[j] === "+" || source[j] === "-") exp += source[j++];
        if (!isDigit(source[j] ?? "")) throw new FormulaError("parse", `malformed exponent at position ${i}`);
        while (j < n && isDigit(source[j]!)) exp += source[j++];
        raw += exp;
        i = j;
      }
      tokens.push({ type: "number", value: raw, pos: start });
      continue;
    }

    // identifier (ref or function name)
    if (isIdentStart(ch)) {
      const start = i;
      let name = "";
      while (i < n && isIdentPart(source[i]!)) name += source[i++];
      tokens.push({ type: "ident", value: name, pos: start });
      continue;
    }

    throw new FormulaError("parse", `unexpected character '${ch}' at position ${i}`);
  }

  return tokens;
}
