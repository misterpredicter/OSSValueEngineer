/**
 * FormulaBuilder domain model (CA6) — the pure, framework-free logic behind the FormulaBuilder
 * composite. The React component (`FormulaBuilder.tsx`) is a thin view over these functions, and
 * the CA6 tests exercise them directly (no jsdom required) so the correctness-critical behavior —
 * autocomplete ranking, live preview, inline validation/cycle detection, distribution sums — is
 * asserted deterministically.
 *
 * Everything here runs over CA4's engine (`@/server/formula`): `parse` for authoring a formula
 * source into an AST, `validateCalc` for the whole-calc reference + cycle gate, `evaluateCalc`
 * for the live preview, and `render` to echo a stored AST back as human text. No `eval`, no
 * network, no clock/random.
 */

import {
  parse,
  render,
  validateCalc,
  evaluateCalc,
  isFormulaError,
  type AstNode,
  type CalcGraphSpec,
  type DerivedNode,
} from "@/server/formula";

export type InputType = "Number" | "Currency" | "Percentage" | "Duration" | "Text";
export type RefKind = "input" | "subtotal" | "total" | "global";

/** A typed input row in the builder. `sampleValue` drives the live preview. */
export interface InputRowDraft {
  refName: string;
  displayName: string;
  type: InputType;
  /** Sample value used ONLY for the live preview (currency in minor units, others as-is). */
  sampleValue?: number;
  globalInputId?: string | null;
  /** Percent-scale (0–100) share for a linked/distribution group; null when not distributed. */
  distributionPct?: number | null;
  distributionGroup?: string | null;
}

/** A derived row (subtotal or total): the user authors a formula `source`, we store its AST. */
export interface DerivedRowDraft {
  refName: string;
  name: string;
  /** Authoring source text (e.g. "hours_saved * hourly_cost * 12"). */
  source: string;
}

/** A workspace GlobalInput referable by name (its value is used in the live preview). */
export interface GlobalRef {
  name: string;
  value?: number;
}

export interface BuilderDraft {
  inputs: InputRowDraft[];
  subtotals: DerivedRowDraft[];
  totals: DerivedRowDraft[];
  globals: GlobalRef[];
}

// ── autocomplete ────────────────────────────────────────────────────

export interface RefSuggestion {
  refName: string;
  kind: RefKind;
  label?: string;
}

/**
 * The full set of names a ref-autocomplete combobox can offer inside this calc: local inputs,
 * local subtotals, local totals, and workspace globals — in that resolution order (blueprint
 * §B.4). Names are de-duplicated on first-seen.
 */
export function buildRefCatalog(draft: Pick<BuilderDraft, "inputs" | "subtotals" | "totals" | "globals">): RefSuggestion[] {
  const out: RefSuggestion[] = [];
  const seen = new Set<string>();
  const push = (refName: string, kind: RefKind, label?: string) => {
    if (!refName || seen.has(refName)) return;
    seen.add(refName);
    out.push({ refName, kind, label });
  };
  for (const i of draft.inputs) push(i.refName, "input", i.displayName);
  for (const s of draft.subtotals) push(s.refName, "subtotal", s.name);
  for (const t of draft.totals) push(t.refName, "total", t.name);
  for (const g of draft.globals) push(g.name, "global", g.name);
  return out;
}

/**
 * Rank suggestions for a typed `fragment`. Case-insensitive. Prefix matches rank above interior
 * substring matches; ties break alphabetically by refName. An empty fragment returns the catalog
 * head (first `limit`). A fragment matching nothing returns `[]`.
 */
export function autocompleteSuggestions(
  catalog: readonly RefSuggestion[],
  fragment: string,
  limit = 8,
): RefSuggestion[] {
  const q = fragment.trim().toLowerCase();
  if (q.length === 0) return catalog.slice(0, limit);
  const scored: { s: RefSuggestion; rank: number }[] = [];
  for (const s of catalog) {
    const name = s.refName.toLowerCase();
    const idx = name.indexOf(q);
    if (idx === -1) continue;
    scored.push({ s, rank: idx === 0 ? 0 : 1 });
  }
  scored.sort((a, b) => a.rank - b.rank || a.s.refName.localeCompare(b.s.refName));
  return scored.slice(0, limit).map((x) => x.s);
}

// ── authoring a single formula source ───────────────────────────────

export type ParseOutcome =
  | { ok: true; ast: AstNode; rendered: string }
  | { ok: false; error: string; code?: string };

/** Parse an authoring source into an AST (authoring path only). `rendered` echoes it back. */
export function parseFormula(source: string): ParseOutcome {
  try {
    const ast = parse(source);
    return { ok: true, ast, rendered: render(ast) };
  } catch (e) {
    if (isFormulaError(e)) return { ok: false, error: e.message, code: e.code };
    return { ok: false, error: e instanceof Error ? e.message : "invalid formula" };
  }
}

// ── whole-calc validation (inline errors + cycles) ──────────────────

export interface BuilderIssue {
  scope: "subtotal" | "total" | "input" | "calc" | "distribution";
  refName?: string;
  message: string;
  code?: string;
}

export interface ValidationOutcome {
  ok: boolean;
  issues: BuilderIssue[];
  /** Present when the failure is a dependency cycle: the ref path of the loop. */
  cyclePath?: string[];
  /** Topological evaluation order when the calc is valid. */
  order?: string[];
}

/** Parse a derived row into a validatable `{ refName, ast }`, capturing parse errors as issues. */
function parseDerived(
  rows: readonly DerivedRowDraft[],
  scope: "subtotal" | "total",
  issues: BuilderIssue[],
): DerivedNode[] {
  const out: DerivedNode[] = [];
  for (const r of rows) {
    const parsed = parseFormula(r.source);
    if (!parsed.ok) {
      issues.push({ scope, refName: r.refName, message: parsed.error, code: parsed.code ?? "parse" });
      continue;
    }
    out.push({ refName: r.refName, ast: parsed.ast });
  }
  return out;
}

/**
 * Validate the whole draft: every derived formula parses, every ref resolves in exactly one
 * scope, the dependency graph is acyclic, and any distribution groups sum to 1.0. Returns a flat
 * list of inline issues (empty when valid). A cycle surfaces as one issue plus `cyclePath`.
 */
export function validateDraft(draft: BuilderDraft): ValidationOutcome {
  const issues: BuilderIssue[] = [];
  const subtotals = parseDerived(draft.subtotals, "subtotal", issues);
  const totals = parseDerived(draft.totals, "total", issues);

  // If a formula failed to parse we cannot resolve refs meaningfully; report parse issues first.
  if (issues.length > 0) return { ok: false, issues };

  try {
    const validated = validateCalc({
      inputRefs: draft.inputs.map((i) => i.refName),
      subtotals,
      totals,
      globalNames: draft.globals.map((g) => g.name),
      distributionGroups: distributionFractionGroups(draft.inputs),
    });
    return { ok: true, issues: [], order: validated.order };
  } catch (e) {
    if (isFormulaError(e)) {
      issues.push({ scope: "calc", refName: e.ref, message: e.message, code: e.code });
      return { ok: false, issues, cyclePath: e.cyclePath };
    }
    throw e;
  }
}

// ── live preview ────────────────────────────────────────────────────

export type PreviewOutcome =
  | { ok: true; derived: Record<string, number>; totals: Record<string, number> }
  | { ok: false; error: string; code?: string };

/**
 * Compute the live preview over sample values: leaf inputs come from each row's `sampleValue`
 * (defaulting to 0), globals from their `value`, and subtotals/totals are evaluated by CA4's
 * `evaluateCalc` in topological order. A parse/eval failure (e.g. divide-by-zero) is returned as
 * a typed error, never thrown, so the UI can show it inline.
 */
export function computePreview(draft: BuilderDraft): PreviewOutcome {
  const issues: BuilderIssue[] = [];
  const subtotals = parseDerived(draft.subtotals, "subtotal", issues);
  const totals = parseDerived(draft.totals, "total", issues);
  if (issues.length > 0) return { ok: false, error: issues[0]!.message, code: issues[0]!.code };

  const scope: Record<string, number> = {};
  for (const i of draft.inputs) scope[i.refName] = i.sampleValue ?? 0;
  for (const g of draft.globals) if (g.value !== undefined) scope[g.name] = g.value;

  const spec: CalcGraphSpec = { inputRefs: draft.inputs.map((i) => i.refName), subtotals, totals };
  try {
    const res = evaluateCalc(spec, scope);
    return { ok: true, derived: res.derived, totals: res.totals };
  } catch (e) {
    if (isFormulaError(e)) return { ok: false, error: e.message, code: e.code };
    return { ok: false, error: e instanceof Error ? e.message : "evaluation failed" };
  }
}

// ── distribution (linked-input siblings) ────────────────────────────

export interface DistributionOutcome {
  ok: boolean;
  /** Sum on the same scale as the inputs (percent scale: 0–100). */
  sum: number;
  message?: string;
}

/**
 * Validate that a set of sibling distribution percentages (percent scale, 0–100) sums to 100
 * within `tol`. This is the UI-facing check for a non-monetary linked calc whose siblings split a
 * whole; CA4's `assertDistribution` does the same thing on the fraction scale (sum = 1.0). Kept
 * separate so the builder can show a live "sums to N%" affordance without dividing by 100 first.
 */
export function validateDistributionPercent(pcts: readonly number[], tol = 0.01): DistributionOutcome {
  let sum = 0;
  for (const p of pcts) {
    if (!Number.isFinite(p)) return { ok: false, sum: NaN, message: "a distribution value is not a number" };
    sum += p;
  }
  const rounded = Math.round(sum * 1e6) / 1e6;
  if (Math.abs(sum - 100) > tol) {
    return { ok: false, sum: rounded, message: `distribution sums to ${rounded}%, expected 100% ± ${tol}` };
  }
  return { ok: true, sum: rounded };
}

/**
 * Collect per-group distribution fractions (percent → fraction) for CA4's whole-calc validator.
 * Inputs are grouped by `distributionGroup`; a group with any percentage present must sum to 1.0.
 */
export function distributionFractionGroups(inputs: readonly InputRowDraft[]): number[][] {
  const groups = new Map<string, number[]>();
  for (const i of inputs) {
    if (i.distributionPct === null || i.distributionPct === undefined) continue;
    const key = i.distributionGroup ?? "__default__";
    const arr = groups.get(key) ?? [];
    arr.push(i.distributionPct / 100);
    groups.set(key, arr);
  }
  return [...groups.values()];
}
