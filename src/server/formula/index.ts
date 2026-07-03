/**
 * Formula engine (CA4) public surface. Pure TS; no framework imports; no `eval`/`Function`/`vm`.
 *
 *   parse(source)                 authoring → AST
 *   validateAst / validateCalc    structural + reference + cycle + distribution gate
 *   evaluate / evaluateCalc       tree-walking evaluation (memoized, capped, guarded)
 *   render / renderPlainLanguage  AST → human string / value trail
 *
 * The stored + evaluated form is ALWAYS the AST; display strings are derived, never re-parsed.
 */

export * from "./ast";
export * from "./errors";
export { tokenize, type Token } from "./tokenizer";
export { parse } from "./parser";
export { buildRefIndex, resolveRef, type RefIndex, type RefKind, type ResolvedRef } from "./refs";
export { buildGraph, type CalcGraphSpec, type DependencyGraph, type DerivedNode } from "./graph";
export {
  validateAst,
  validateCalc,
  assertDistribution,
  type ValidateAstOptions,
  type ValidateCalcSpec,
  type ValidatedCalc,
} from "./validate";
export {
  evaluate,
  evaluateCalc,
  type RefScope,
  type EvalOptions,
  type CalcEvalResult,
} from "./evaluate";
export { render, renderPlainLanguage, type PlainScope, type PlainRef } from "./render";
