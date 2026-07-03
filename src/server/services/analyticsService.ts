/**
 * analyticsService (CA8) — the read-model pipeline that powers `/api/v1/analytics/*` and the
 * Views + Tiles UI. Two responsibilities:
 *
 *  1. `rebuildBusinessCaseSummary` — recompute ONE `BusinessCaseSummary` row for a business case
 *     from its live domain rows, via the CA4 valuation engine. This is the ONLY writer of the
 *     `BusinessCaseSummary` read model; it is invoked exclusively by the DomainEvent handler in
 *     `src/server/events/handlers/summary.ts` (never hand-set from a mutation path). The summary
 *     is a projection, so it is rebuilt outside the kernel/`can()` pipeline directly on the repo.
 *
 *  2. Rollups (`getPipelineRollup`, `getUseCaseRollup`, `listBusinessCaseSummaries`) — pure read
 *     aggregations over the summary read model + domain rows, `can(view)`-gated. CA9 wires these
 *     behind REST routes; the functions are transport-agnostic.
 *
 * Money is INTEGER MINOR UNITS throughout. The internal-only `guardrailFlag` from the valuation
 * engine is deliberately NOT projected into the summary (external safety, blueprint §B.4 R6).
 */

import type { TenantRepo } from "../db/tenantRepo";
import type { Clock } from "@/lib/clock";
import type { IdGen } from "@/lib/ids";
import { can, type AuthContext } from "../auth/types";
import { ForbiddenError } from "./errors";
import { getRuntime } from "./runtime";
import { evaluateCalc, type CalcGraphSpec, type AstNode } from "../formula";
import { computeValuation, type FeeDTO, type GuardrailDTO } from "../valuation";

// ── row shapes we read ────────────────────────────────────────────────
interface BusinessCaseRow {
  id: string;
  workspaceId: string;
  opportunityId: string | null;
  name: string;
  ownerUserId: string;
  currency: string;
  contractLengthMonths: number;
  levelOfDetail: string;
  lifecycle: string;
  createdAt: Date;
}
interface ScenarioRow {
  id: string;
  businessCaseId: string;
  name: string;
  kind: string;
  isRealization: boolean;
  createdAt?: Date;
}
interface CardRow {
  id: string;
  scenarioId: string;
  templateUseCaseId: string;
  name: string;
  valueCategory: string;
}
interface CalcRow {
  id: string;
  useCaseCardId: string | null;
}
interface InputRow {
  id: string;
  refName: string;
  valueNumber: number | null;
  valueMinor: number | null;
  defaultValue: number | null;
  globalInputId: string | null;
  linkedFromSubtotalId: string | null;
}
interface SubtotalRow {
  id: string;
  refName: string;
  ast: unknown;
  isPrimary: boolean;
}
interface TotalRow {
  id: string;
  refName: string;
  ast: unknown;
}
interface GlobalInputRow {
  id: string;
  valueNumber: number | null;
  valueMinor: number | null;
}
interface InvestmentRow {
  id: string;
  scenarioId: string;
}
interface FeeRow {
  feeType: string;
  interval: string | null;
  yearValuesJson: unknown;
}
interface GuardrailRow {
  minRoi: number | null;
  maxRoi: number | null;
}
interface ValueSummaryRow {
  scenarioId: string;
  realizedToDateMinor: number;
}
interface OpportunityRow {
  id: string;
  accountId: string;
  stage: string | null;
  status: string | null;
}
interface AccountRow {
  id: string;
  name: string;
}
interface UserRow {
  id: string;
  name: string | null;
}

export interface RebuildDeps {
  clock: Clock;
  idGen: IdGen;
}

// ── the projected summary shape (mirrors the BusinessCaseSummary model) ─
export interface BusinessCaseSummaryRow {
  id: string;
  workspaceId: string;
  businessCaseId: string;
  accountName: string | null;
  ownerName: string | null;
  currency: string;
  annualBenefitMinor: number;
  annualInvestmentMinor: number;
  roi: number | null;
  paybackMonths: number | null;
  contractLengthMonths: number;
  useCaseCount: number;
  levelOfDetail: string;
  numberOfVisits: number;
  externalCollaborators: number;
  scenarioMode: string | null;
  valueRealizedToDateMinor: number;
  status: string | null;
  stage: string | null;
  url: string | null;
  createdAt: Date;
  updatedAt: Date;
}

// ──────────────────────────────────────────────────────────────────────
// Scenario valuation — evaluate every card's Totals via CA4, sum benefits.
// ──────────────────────────────────────────────────────────────────────

/** Resolve a leaf CalcInput to a numeric scope value (money in minor units, else the number). */
function resolveLeafValue(inp: InputRow, globals: Map<string, GlobalInputRow>): number {
  if (inp.globalInputId) {
    const g = globals.get(inp.globalInputId);
    if (g) return g.valueMinor ?? g.valueNumber ?? 0;
  }
  return inp.valueMinor ?? inp.valueNumber ?? inp.defaultValue ?? 0;
}

/**
 * Annual benefit (minor units) for a single card: sum of every Total across the card's
 * calculations, each evaluated through CA4's engine. Any calc that fails to evaluate (unresolved
 * ref, cycle, non-finite) contributes 0 — the read model must never crash the outbox sweep.
 */
async function cardBenefitMinor(
  repo: TenantRepo,
  workspaceId: string,
  cardId: string,
  globals: Map<string, GlobalInputRow>,
): Promise<number> {
  const calcs = await repo.findMany<CalcRow>("Calculation", workspaceId, { useCaseCardId: cardId });
  let benefit = 0;
  for (const calc of calcs) {
    const inputs = await repo.findMany<InputRow>("CalcInput", workspaceId, { calculationId: calc.id });
    const subtotals = await repo.findManyChild<SubtotalRow>("Subtotal", { calculationId: calc.id });
    const totals = await repo.findManyChild<TotalRow>("Total", { calculationId: calc.id });
    if (totals.length === 0) continue;

    const subtotalRefById = new Map(subtotals.map((s) => [s.id, s.refName] as const));
    const linkedInputs: { refName: string; fromRefName: string }[] = [];
    const scope: Record<string, number> = {};
    const leafRefs: string[] = [];
    for (const inp of inputs) {
      if (inp.linkedFromSubtotalId) {
        const from = subtotalRefById.get(inp.linkedFromSubtotalId);
        if (from) {
          linkedInputs.push({ refName: inp.refName, fromRefName: from });
          continue;
        }
      }
      scope[inp.refName] = resolveLeafValue(inp, globals);
      leafRefs.push(inp.refName);
    }

    const spec: CalcGraphSpec = {
      inputRefs: leafRefs,
      subtotals: subtotals.map((s) => ({ refName: s.refName, ast: s.ast as AstNode })),
      totals: totals.map((t) => ({ refName: t.refName, ast: t.ast as AstNode })),
      linkedInputs,
    };
    try {
      const { totals: totalValues } = evaluateCalc(spec, scope);
      for (const v of Object.values(totalValues)) benefit += Math.round(v);
    } catch {
      // defensive: an un-evaluable calc contributes nothing rather than failing the projection.
    }
  }
  return benefit;
}

/** Fees (minor units) for a scenario's Investment, adapted to the valuation engine's DTO. */
async function scenarioFees(repo: TenantRepo, scenarioId: string): Promise<FeeDTO[]> {
  const investment = await repo.findFirstChild<InvestmentRow>("Investment", { scenarioId });
  if (!investment) return [];
  const fees = await repo.findManyChild<FeeRow>("InvestmentFee", { investmentId: investment.id });
  return fees.map((f) => ({
    feeType: f.feeType === "one_time" ? "one_time" : "recurring",
    interval: f.interval ?? undefined,
    yearValuesMinor: Array.isArray(f.yearValuesJson) ? (f.yearValuesJson as number[]) : [],
  }));
}

/** Pick the scenario that drives the summary's projected numbers: baseline first, else earliest. */
function pickPrimaryScenario(scenarios: ScenarioRow[]): ScenarioRow | undefined {
  const nonRealization = scenarios.filter((s) => !s.isRealization);
  const pool = nonRealization.length > 0 ? nonRealization : scenarios;
  const baseline = pool.find((s) => s.kind === "baseline");
  return baseline ?? pool[0];
}

// ──────────────────────────────────────────────────────────────────────
// Rebuild — the sole writer of BusinessCaseSummary.
// ──────────────────────────────────────────────────────────────────────

/**
 * Recompute the `BusinessCaseSummary` row for one business case and upsert it. Idempotent: two
 * rebuilds off identical domain rows write identical values. Returns the projected row, or null
 * if the business case no longer exists (deleted before the event was dispatched).
 *
 * INVARIANT: this is the only function anywhere that writes `BusinessCaseSummary`.
 */
export async function rebuildBusinessCaseSummary(
  repo: TenantRepo,
  workspaceId: string,
  businessCaseId: string,
  deps: RebuildDeps,
): Promise<BusinessCaseSummaryRow | null> {
  const bc = await repo.findById<BusinessCaseRow>("BusinessCase", workspaceId, businessCaseId);
  if (!bc) return null;

  const scenarios = await repo.findMany<ScenarioRow>("Scenario", workspaceId, { businessCaseId });
  const primary = pickPrimaryScenario(scenarios);

  // Shared globals for scope resolution.
  const globalRows = await repo.findMany<GlobalInputRow>("GlobalInput", workspaceId, {});
  const globals = new Map(globalRows.map((g) => [g.id, g] as const));

  let cardBenefits: number[] = [];
  let useCaseCount = 0;
  if (primary) {
    const cards = await repo.findMany<CardRow>("UseCaseCard", workspaceId, { scenarioId: primary.id });
    useCaseCount = cards.length;
    cardBenefits = await Promise.all(cards.map((c) => cardBenefitMinor(repo, workspaceId, c.id, globals)));
  }

  const fees = primary ? await scenarioFees(repo, primary.id) : [];
  const guardrailRow = await repo.findFirst<GuardrailRow>("RoiGuardrail", workspaceId, {});
  const guardrail: GuardrailDTO | null = guardrailRow
    ? { minRoi: guardrailRow.minRoi, maxRoi: guardrailRow.maxRoi }
    : null;

  const valuation = computeValuation({ cardBenefitsMinor: cardBenefits, fees, guardrail });

  // Realized-to-date: sum the ValueSummary read model across this case's scenarios (CA7 writes it).
  let valueRealizedToDateMinor = 0;
  for (const s of scenarios) {
    const vs = await repo.findFirstChild<ValueSummaryRow>("ValueSummary", { scenarioId: s.id });
    if (vs) valueRealizedToDateMinor += vs.realizedToDateMinor ?? 0;
  }

  // Denormalized labels + pipeline fields.
  let accountName: string | null = null;
  let stage: string | null = null;
  let oppStatus: string | null = null;
  if (bc.opportunityId) {
    const opp = await repo.findById<OpportunityRow>("Opportunity", workspaceId, bc.opportunityId);
    if (opp) {
      stage = opp.stage ?? null;
      oppStatus = opp.status ?? null;
      const account = await repo.findById<AccountRow>("Account", workspaceId, opp.accountId);
      accountName = account?.name ?? null;
    }
  }
  const owner = await repo.findById<UserRow>("User", workspaceId, bc.ownerUserId);

  const now = deps.clock.date();
  const fields = {
    accountName,
    ownerName: owner?.name ?? null,
    currency: bc.currency,
    annualBenefitMinor: valuation.annualBenefitMinor,
    annualInvestmentMinor: valuation.annualInvestmentMinor,
    roi: valuation.roiMultiple,
    paybackMonths: valuation.paybackMonths,
    contractLengthMonths: bc.contractLengthMonths,
    useCaseCount,
    levelOfDetail: bc.levelOfDetail,
    numberOfVisits: 0,
    externalCollaborators: 0,
    scenarioMode: primary ? primary.kind : null,
    valueRealizedToDateMinor,
    status: oppStatus ?? bc.lifecycle,
    stage,
    url: `/cases/${bc.id}`,
    updatedAt: now,
  };

  const existing = await repo.findFirst<BusinessCaseSummaryRow>("BusinessCaseSummary", workspaceId, {
    businessCaseId,
  });
  if (existing) {
    return repo.updateById<BusinessCaseSummaryRow>("BusinessCaseSummary", workspaceId, existing.id, fields);
  }
  return repo.create<BusinessCaseSummaryRow>("BusinessCaseSummary", workspaceId, {
    id: deps.idGen.next(),
    businessCaseId,
    createdAt: bc.createdAt ?? now,
    ...fields,
  });
}

// ──────────────────────────────────────────────────────────────────────
// Read aggregations (can(view)-gated). CA9 wires these behind REST.
// ──────────────────────────────────────────────────────────────────────

export async function listBusinessCaseSummaries(ctx: AuthContext): Promise<BusinessCaseSummaryRow[]> {
  if (!can(ctx, "view")) throw new ForbiddenError("view", "BusinessCaseSummary");
  return getRuntime().repo.findMany<BusinessCaseSummaryRow>(
    "BusinessCaseSummary",
    ctx.workspaceId,
    {},
    { orderBy: { annualBenefitMinor: "desc" } },
  );
}

export interface PipelineStageRollup {
  stage: string;
  caseCount: number;
  totalAnnualBenefitMinor: number;
  totalAnnualInvestmentMinor: number;
  totalRealizedToDateMinor: number;
  avgRoi: number | null;
}

/** `analytics/pipeline` — pipeline value grouped by opportunity stage. */
export async function getPipelineRollup(ctx: AuthContext): Promise<PipelineStageRollup[]> {
  const summaries = await listBusinessCaseSummaries(ctx);
  const byStage = new Map<string, BusinessCaseSummaryRow[]>();
  for (const s of summaries) {
    const key = s.stage ?? "Unstaged";
    (byStage.get(key) ?? byStage.set(key, []).get(key)!).push(s);
  }
  const rollups: PipelineStageRollup[] = [];
  for (const [stage, rows] of byStage) {
    const rois = rows.map((r) => r.roi).filter((r): r is number => r != null);
    rollups.push({
      stage,
      caseCount: rows.length,
      totalAnnualBenefitMinor: rows.reduce((a, r) => a + r.annualBenefitMinor, 0),
      totalAnnualInvestmentMinor: rows.reduce((a, r) => a + r.annualInvestmentMinor, 0),
      totalRealizedToDateMinor: rows.reduce((a, r) => a + r.valueRealizedToDateMinor, 0),
      avgRoi: rois.length ? rois.reduce((a, r) => a + r, 0) / rois.length : null,
    });
  }
  return rollups.sort((a, b) => b.totalAnnualBenefitMinor - a.totalAnnualBenefitMinor);
}

const WON_LIFECYCLES = new Set(["closed_won", "realization_active", "renewal"]);

export interface UseCaseRollup {
  templateUseCaseId: string;
  name: string;
  valueCategory: string;
  cardCount: number;
  caseCount: number;
  wonCaseCount: number;
  winRate: number | null;
  totalAnnualBenefitMinor: number;
}

/**
 * `analytics/use-cases` — roll up cards across the workspace by their source use-case template:
 * how often each use case is used, win-rate of the cases that include it, and total projected
 * benefit contributed. Powers the seeded "win-rate by use case" tile.
 */
export async function getUseCaseRollup(ctx: AuthContext): Promise<UseCaseRollup[]> {
  if (!can(ctx, "view")) throw new ForbiddenError("view", "UseCaseCard");
  const repo = getRuntime().repo;
  const ws = ctx.workspaceId;

  const cases = await repo.findMany<BusinessCaseRow>("BusinessCase", ws, {});
  const lifecycleByCase = new Map(cases.map((c) => [c.id, c.lifecycle] as const));

  const scenarios = await repo.findMany<ScenarioRow>("Scenario", ws, {});
  const caseByScenario = new Map(scenarios.map((s) => [s.id, s.businessCaseId] as const));

  const globalRows = await repo.findMany<GlobalInputRow>("GlobalInput", ws, {});
  const globals = new Map(globalRows.map((g) => [g.id, g] as const));

  const cards = await repo.findMany<CardRow>("UseCaseCard", ws, {});

  interface Agg {
    name: string;
    valueCategory: string;
    cardCount: number;
    caseIds: Set<string>;
    wonCaseIds: Set<string>;
    totalAnnualBenefitMinor: number;
  }
  const byUseCase = new Map<string, Agg>();

  for (const card of cards) {
    const businessCaseId = caseByScenario.get(card.scenarioId);
    if (!businessCaseId) continue;
    let agg = byUseCase.get(card.templateUseCaseId);
    if (!agg) {
      agg = {
        name: card.name,
        valueCategory: card.valueCategory,
        cardCount: 0,
        caseIds: new Set(),
        wonCaseIds: new Set(),
        totalAnnualBenefitMinor: 0,
      };
      byUseCase.set(card.templateUseCaseId, agg);
    }
    agg.cardCount += 1;
    agg.caseIds.add(businessCaseId);
    if (WON_LIFECYCLES.has(lifecycleByCase.get(businessCaseId) ?? "")) agg.wonCaseIds.add(businessCaseId);
    agg.totalAnnualBenefitMinor += await cardBenefitMinor(repo, ws, card.id, globals);
  }

  const rollups: UseCaseRollup[] = [];
  for (const [templateUseCaseId, a] of byUseCase) {
    rollups.push({
      templateUseCaseId,
      name: a.name,
      valueCategory: a.valueCategory,
      cardCount: a.cardCount,
      caseCount: a.caseIds.size,
      wonCaseCount: a.wonCaseIds.size,
      winRate: a.caseIds.size ? a.wonCaseIds.size / a.caseIds.size : null,
      totalAnnualBenefitMinor: a.totalAnnualBenefitMinor,
    });
  }
  return rollups.sort((x, y) => y.totalAnnualBenefitMinor - x.totalAnnualBenefitMinor);
}

/** Bundle every dataset the default analytics view renders from, in one call. */
export interface AnalyticsDataset {
  summaries: BusinessCaseSummaryRow[];
  pipeline: PipelineStageRollup[];
  useCases: UseCaseRollup[];
}

export async function getAnalyticsDataset(ctx: AuthContext): Promise<AnalyticsDataset> {
  const [summaries, pipeline, useCases] = await Promise.all([
    listBusinessCaseSummaries(ctx),
    getPipelineRollup(ctx),
    getUseCaseRollup(ctx),
  ]);
  return { summaries, pipeline, useCases };
}
