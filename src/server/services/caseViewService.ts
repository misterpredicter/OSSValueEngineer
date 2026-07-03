/**
 * caseViewService (CA5) — READ-MODEL AGGREGATION for the Case Canvas.
 *
 * This is a read-only projection service: it never mutates. It loads a business case with its
 * scenarios, cards, instance calculations, inputs/subtotals/totals, investment fees, and the
 * workspace ROI guardrail, then runs CA4's engine (`evaluateCalc` + `computeValuation`) to
 * produce a fully-computed `CaseView` the UI can render without any client-side math.
 *
 * Two products:
 *   - `getCaseView(ctx, businessCaseId)` — the INTERNAL view. Carries the guardrail flag,
 *     investment detail, and per-input provenance. For Edit / internal Present.
 *   - `toExternalCaseView(view, opts)` — the REDACTED view for `/share/{token}` present mode.
 *     STRIPS the guardrail flag entirely, drops internal-only input provenance, and hides the
 *     investment/scenarios sections unless the seller explicitly enabled them (progressive
 *     external disclosure, blueprint R6). The external DTO is a distinct object built on the
 *     server — the internal fields are never present in it, so they cannot leak via the client.
 *
 * All money is minor units (blueprint C1). Determinism: pure over the loaded rows + CA4 engine;
 * no clock/random. Evaluation errors on a single card are caught and surfaced as `card.error`
 * with a null benefit so one broken formula never blanks the whole case.
 */

import { can, type AuthContext } from "../auth/types";
import { ForbiddenError } from "./errors";
import { getRuntime } from "./runtime";
import { evaluateCalc } from "../formula/evaluate";
import { renderPlainLanguage, type PlainRef } from "../formula/render";
import { computeValuation } from "../valuation/roi";
import type { AstNode } from "./astShape";
import { selectShownTotals } from "./totalSelection";
import type { ValuationResult } from "../valuation/types";

// ── row shapes (as read from the repo) ───────────────────────────────
interface BusinessCaseRow {
  id: string;
  name: string;
  ownerUserId: string;
  currency: string;
  contractLengthMonths: number;
  lifecycle: string;
  opportunityId: string | null;
}
interface ScenarioRow {
  id: string;
  businessCaseId: string;
  name: string;
  kind: string;
  isRealization: boolean;
}
interface CardRow {
  id: string;
  scenarioId: string;
  name: string;
  description: string | null;
  valueCategory: string;
  order: number;
}
interface CalcRow {
  id: string;
  useCaseCardId: string | null;
  name: string;
  mode: string;
}
interface InputRow {
  id: string;
  calculationId: string;
  refName: string;
  displayName: string;
  type: string;
  unit: string | null;
  defaultValue: number | null;
  highlighted: boolean;
  category: string | null;
  valueNumber: number | null;
  valueMinor: number | null;
  valueMode: string;
  globalInputId: string | null;
  source: string | null;
  assumption: boolean;
}
interface SubtotalRow {
  id: string;
  calculationId: string;
  name: string;
  refName: string;
  ast: unknown;
  isPrimary: boolean;
}
interface TotalRow {
  id: string;
  calculationId: string;
  name: string;
  refName: string;
  ast: unknown;
  shownOnCard: boolean;
}
interface GlobalInputRow {
  id: string;
  name: string;
  type: string;
  valueNumber: number | null;
  valueMinor: number | null;
}
interface FeeRow {
  id: string;
  name: string;
  feeType: string;
  interval: string;
  yearValuesJson: unknown;
}
interface GuardrailRow {
  minRoi: number | null;
  maxRoi: number | null;
}
interface OpportunityRow {
  id: string;
  name: string;
  accountId: string;
  stage: string | null;
  amountMinor: number | null;
}
interface AccountRow {
  id: string;
  name: string;
  industry: string | null;
}

// ── view-model (serializable; the UI's only contract) ─────────────────
export interface InputView {
  refName: string;
  displayName: string;
  type: string;
  unit: string | null;
  /** Resolved numeric value used in evaluation (minor units for Currency, else raw). */
  value: number | null;
  highlighted: boolean;
  category: string | null;
  /** Internal-only provenance — stripped from the external view. */
  source: string | null;
  assumption: boolean;
  fromGlobal: boolean;
}
export interface DerivedView {
  refName: string;
  name: string;
  value: number | null;
  /** Plain-language "formula bar for humans" trail for the FormulaTrail popover. */
  plain: string;
}
export interface CardView {
  id: string;
  name: string;
  description: string | null;
  valueCategory: string;
  order: number;
  inputs: InputView[];
  subtotals: DerivedView[];
  totals: DerivedView[];
  /** Annual benefit for this card, minor units; null when a formula could not evaluate. */
  benefitMinor: number | null;
  error: string | null;
}
export interface FeeView {
  name: string;
  feeType: string;
  interval: string;
  /** One amount per contract year (minor units). */
  yearValuesMinor: number[];
}
export interface ScenarioView {
  id: string;
  name: string;
  kind: string;
  isRealization: boolean;
  cards: CardView[];
  fees: FeeView[];
  /** Full internal valuation (carries `guardrailFlag`). */
  valuation: ValuationResult;
}
export interface DealContextView {
  accountName: string | null;
  industry: string | null;
  opportunityName: string | null;
  stage: string | null;
  opportunityAmountMinor: number | null;
}
export interface CaseView {
  id: string;
  name: string;
  lifecycle: string;
  currency: string;
  contractLengthMonths: number;
  ownerUserId: string;
  dealContext: DealContextView;
  guardrail: { minRoi: number | null; maxRoi: number | null } | null;
  scenarios: ScenarioView[];
  /** Default scenario to show (baseline first, else the first scenario). */
  defaultScenarioId: string | null;
}

// ── resolution helpers ───────────────────────────────────────────────

/** Resolve an input's numeric value for evaluation (minor units for money, else raw). */
function resolveInputValue(inp: InputRow, globals: Map<string, GlobalInputRow>): number | null {
  if (inp.globalInputId) {
    const g = globals.get(inp.globalInputId);
    if (!g) return null;
    return g.type === "Currency" ? g.valueMinor ?? null : g.valueNumber ?? null;
  }
  if (inp.type === "Currency") return inp.valueMinor ?? null;
  const raw = inp.valueNumber ?? inp.defaultValue;
  return raw ?? null;
}

interface EvaluatedCalc {
  benefitMinor: number | null;
  derived: Record<string, number>;
  scope: Record<string, number>;
  error: string | null;
}

/** Evaluate one instance calc's totals into a benefit (minor units) + derived values. */
function evaluateInstanceCalc(
  inputs: InputRow[],
  subtotals: SubtotalRow[],
  totals: TotalRow[],
  globals: Map<string, GlobalInputRow>,
): EvaluatedCalc {
  const scope: Record<string, number> = {};
  for (const inp of inputs) {
    const v = resolveInputValue(inp, globals);
    if (v !== null && Number.isFinite(v)) scope[inp.refName] = v;
  }
  try {
    const result = evaluateCalc(
      {
        inputRefs: inputs.map((i) => i.refName),
        subtotals: subtotals.map((s) => ({ refName: s.refName, ast: s.ast as AstNode })),
        totals: totals.map((t) => ({ refName: t.refName, ast: t.ast as AstNode })),
      },
      scope,
    );
    const pick = selectShownTotals(totals);
    let benefit = 0;
    let any = false;
    for (const t of pick) {
      const v = result.totals[t.refName];
      if (v !== undefined) {
        benefit += v;
        any = true;
      }
    }
    return {
      benefitMinor: any ? Math.round(benefit) : null,
      derived: result.derived,
      scope,
      error: null,
    };
  } catch (e) {
    return { benefitMinor: null, derived: {}, scope, error: e instanceof Error ? e.message : String(e) };
  }
}

/** Build a plain-language trail scope: refName → label + current value. */
function plainScope(
  inputs: InputRow[],
  subtotals: SubtotalRow[],
  totals: TotalRow[],
  scope: Record<string, number>,
  derived: Record<string, number>,
): (refName: string) => PlainRef | undefined {
  const labels = new Map<string, string>();
  for (const i of inputs) labels.set(i.refName, i.displayName);
  for (const s of subtotals) labels.set(s.refName, s.name);
  for (const t of totals) labels.set(t.refName, t.name);
  return (refName: string) => {
    const label = labels.get(refName);
    const value = derived[refName] ?? scope[refName];
    if (label === undefined && value === undefined) return undefined;
    return { label, value };
  };
}

// ── main loader ──────────────────────────────────────────────────────

/**
 * Load and compute the full internal `CaseView`. Requires `view` on the case. Returns null if
 * the case is not found in the caller's workspace (cross-tenant id → null, 404 semantics).
 */
export async function getCaseView(ctx: AuthContext, businessCaseId: string): Promise<CaseView | null> {
  if (!can(ctx, "view", { type: "BusinessCase", id: businessCaseId })) {
    throw new ForbiddenError("view", "BusinessCase");
  }
  const repo = getRuntime().repo;
  const bc = await repo.findById<BusinessCaseRow>("BusinessCase", ctx.workspaceId, businessCaseId);
  if (!bc) return null;

  // Guardrail + globals (workspace-scoped, loaded once).
  const guardrailRow = await repo.findFirst<GuardrailRow>("RoiGuardrail", ctx.workspaceId);
  const globalRows = await repo.findMany<GlobalInputRow>("GlobalInput", ctx.workspaceId);
  const globals = new Map(globalRows.map((g) => [g.id, g]));

  // Deal context (best-effort; a standalone case has none).
  let dealContext: DealContextView = {
    accountName: null,
    industry: null,
    opportunityName: null,
    stage: null,
    opportunityAmountMinor: null,
  };
  if (bc.opportunityId) {
    const opp = await repo.findById<OpportunityRow>("Opportunity", ctx.workspaceId, bc.opportunityId);
    if (opp) {
      const account = await repo.findById<AccountRow>("Account", ctx.workspaceId, opp.accountId);
      dealContext = {
        accountName: account?.name ?? null,
        industry: account?.industry ?? null,
        opportunityName: opp.name,
        stage: opp.stage,
        opportunityAmountMinor: opp.amountMinor,
      };
    }
  }

  const scenarioRows = await repo.findMany<ScenarioRow>(
    "Scenario",
    ctx.workspaceId,
    { businessCaseId },
    { orderBy: { name: "asc" } },
  );

  const scenarios: ScenarioView[] = [];
  for (const s of scenarioRows) {
    const cardRows = await repo.findMany<CardRow>(
      "UseCaseCard",
      ctx.workspaceId,
      { scenarioId: s.id },
      { orderBy: [{ order: "asc" }, { id: "asc" }] },
    );

    const cards: CardView[] = [];
    for (const card of cardRows) {
      const calcs = await repo.findMany<CalcRow>("Calculation", ctx.workspaceId, { useCaseCardId: card.id });
      const inputViews: InputView[] = [];
      const subtotalViews: DerivedView[] = [];
      const totalViews: DerivedView[] = [];
      let benefit = 0;
      let benefitKnown = false;
      let cardError: string | null = null;

      for (const calc of calcs) {
        const inputs = await repo.findMany<InputRow>("CalcInput", ctx.workspaceId, { calculationId: calc.id });
        const subtotals = await repo.findManyChild<SubtotalRow>("Subtotal", { calculationId: calc.id });
        const totals = await repo.findManyChild<TotalRow>("Total", { calculationId: calc.id });

        const ev = evaluateInstanceCalc(inputs, subtotals, totals, globals);
        if (ev.error) cardError = ev.error;
        if (ev.benefitMinor !== null) {
          benefit += ev.benefitMinor;
          benefitKnown = true;
        }

        const ps = plainScope(inputs, subtotals, totals, ev.scope, ev.derived);
        for (const i of inputs) {
          inputViews.push({
            refName: i.refName,
            displayName: i.displayName,
            type: i.type,
            unit: i.unit,
            value: ev.scope[i.refName] ?? resolveInputValue(i, globals),
            highlighted: i.highlighted,
            category: i.category,
            source: i.source,
            assumption: i.assumption,
            fromGlobal: i.globalInputId !== null,
          });
        }
        for (const s2 of subtotals) {
          subtotalViews.push({
            refName: s2.refName,
            name: s2.name,
            value: ev.derived[s2.refName] ?? null,
            plain: renderPlainLanguage(s2.ast as AstNode, ps),
          });
        }
        for (const t of totals) {
          totalViews.push({
            refName: t.refName,
            name: t.name,
            value: ev.derived[t.refName] ?? null,
            plain: renderPlainLanguage(t.ast as AstNode, ps),
          });
        }
      }

      cards.push({
        id: card.id,
        name: card.name,
        description: card.description,
        valueCategory: card.valueCategory,
        order: card.order,
        inputs: inputViews,
        subtotals: subtotalViews,
        totals: totalViews,
        benefitMinor: benefitKnown ? Math.round(benefit) : null,
        error: cardError,
      });
    }

    // Investment fees for this scenario.
    const investment = await repo.findFirstChild<{ id: string }>("Investment", { scenarioId: s.id });
    const feeRows = investment
      ? await repo.findManyChild<FeeRow>("InvestmentFee", { investmentId: investment.id })
      : [];
    const fees: FeeView[] = feeRows.map((f) => ({
      name: f.name,
      feeType: f.feeType,
      interval: f.interval,
      yearValuesMinor: Array.isArray(f.yearValuesJson) ? (f.yearValuesJson as number[]) : [],
    }));

    const valuation = computeValuation({
      cardBenefitsMinor: cards.map((c) => c.benefitMinor ?? 0),
      fees: fees.map((f) => ({
        feeType: f.feeType === "one_time" ? "one_time" : "recurring",
        interval: f.interval,
        yearValuesMinor: f.yearValuesMinor,
      })),
      guardrail: guardrailRow ? { minRoi: guardrailRow.minRoi, maxRoi: guardrailRow.maxRoi } : null,
    });

    scenarios.push({
      id: s.id,
      name: s.name,
      kind: s.kind,
      isRealization: s.isRealization,
      cards,
      fees,
      valuation,
    });
  }

  const baseline = scenarios.find((s) => s.kind === "baseline") ?? scenarios[0];

  return {
    id: bc.id,
    name: bc.name,
    lifecycle: bc.lifecycle,
    currency: bc.currency,
    contractLengthMonths: bc.contractLengthMonths,
    ownerUserId: bc.ownerUserId,
    dealContext,
    guardrail: guardrailRow ? { minRoi: guardrailRow.minRoi, maxRoi: guardrailRow.maxRoi } : null,
    scenarios,
    defaultScenarioId: baseline?.id ?? null,
  };
}

// ── external (redacted) projection ───────────────────────────────────

export interface ExternalDerivedView {
  name: string;
  value: number | null;
  plain: string;
}
export interface ExternalCardView {
  id: string;
  name: string;
  description: string | null;
  valueCategory: string;
  totals: ExternalDerivedView[];
  benefitMinor: number | null;
}
export interface ExternalScenarioView {
  id: string;
  name: string;
  cards: ExternalCardView[];
  annualBenefitMinor: number;
  roiMultiple: number | null;
  paybackMonths: number | null;
  /** Present only when the seller enabled the investment tab. Never the guardrail flag. */
  annualInvestmentMinor?: number;
}
export interface ExternalCaseView {
  id: string;
  name: string;
  currency: string;
  contractLengthMonths: number;
  dealContext: { accountName: string | null; opportunityName: string | null };
  scenarios: ExternalScenarioView[];
}

export interface ExternalViewOptions {
  /** Show more than the primary scenario (default: primary only). */
  showAllScenarios?: boolean;
  /** Include per-scenario annual investment total (default: hidden). */
  showInvestment?: boolean;
  /** Which scenario to present when not showing all (default: the case's default scenario). */
  scenarioId?: string;
}

/**
 * Build the redacted external present DTO. This constructs a NEW object graph containing only
 * fields safe for an external audience: no `guardrailFlag`, no input-level provenance, no fee
 * breakdown (only an optional annual investment total), no lifecycle/owner. Progressive
 * disclosure: only the selected scenario is included unless `showAllScenarios` is set.
 */
export function toExternalCaseView(view: CaseView, opts: ExternalViewOptions = {}): ExternalCaseView {
  const selectedId = opts.scenarioId ?? view.defaultScenarioId;
  const chosen = opts.showAllScenarios
    ? view.scenarios
    : view.scenarios.filter((s) => s.id === selectedId);
  const scenarios = (chosen.length > 0 ? chosen : view.scenarios.slice(0, 1)).map((s): ExternalScenarioView => ({
    id: s.id,
    name: s.name,
    cards: s.cards.map((c) => ({
      id: c.id,
      name: c.name,
      description: c.description,
      valueCategory: c.valueCategory,
      totals: c.totals.map((t) => ({ name: t.name, value: t.value, plain: t.plain })),
      benefitMinor: c.benefitMinor,
    })),
    annualBenefitMinor: s.valuation.annualBenefitMinor,
    roiMultiple: s.valuation.roiMultiple,
    paybackMonths: s.valuation.paybackMonths,
    ...(opts.showInvestment ? { annualInvestmentMinor: s.valuation.annualInvestmentMinor } : {}),
  }));

  return {
    id: view.id,
    name: view.name,
    currency: view.currency,
    contractLengthMonths: view.contractLengthMonths,
    dealContext: {
      accountName: view.dealContext.accountName,
      opportunityName: view.dealContext.opportunityName,
    },
    scenarios,
  };
}
