/**
 * realizationService — the close-won bridge. `closeWon` opens the SINGLE realization scenario
 * for a business case by cloning a chosen baseline scenario's cards (and their calc graphs)
 * into a new `kind=realization` scenario, then advancing the case lifecycle. No re-keying: the
 * realization is a snapshot of the agreed baseline. The exactly-one-realization invariant is
 * enforced here and in scenarioService.
 *
 * The per-card estimate→actual conversion is a separate, explicit step
 * (`calculationService.convertCalculationToTracking`) taken on the realization scenario's cards.
 */

import { z } from "zod";
import { runMutation } from "./kernel";
import { can, type AuthContext } from "../auth/types";
import { ForbiddenError, InvariantError, NotFoundError } from "./errors";
import { getRuntime } from "./runtime";
import { isMonthKey } from "@/lib/dates";
import { canTransition, type BusinessCaseRow, type ScenarioRow } from "./businessCaseService";
import { copyCalculations } from "./_copy";
import { computeScenarioSummaryData, type ScenarioSummaryData } from "./valueSummaryService";

interface CardRow {
  id: string;
  templateUseCaseId: string;
  templateVersionRef: number;
  name: string;
  description: string | null;
  valueCategory: string;
  startMonth: number | null;
  endMonth: number | null;
  order: number;
}

const closeWonSchema = z.object({
  businessCaseId: z.string().min(1),
  /** The baseline (or alternative) scenario the customer agreed to; its cards seed realization. */
  baselineScenarioId: z.string().min(1),
});
export type CloseWonArgs = z.infer<typeof closeWonSchema>;

export interface CloseWonResult {
  businessCase: BusinessCaseRow;
  realizationScenario: ScenarioRow;
}

export async function closeWon(ctx: AuthContext, args: CloseWonArgs) {
  return runMutation<CloseWonArgs, CloseWonResult>({
    ctx,
    permission: "edit",
    action: "business_case.close_won",
    auditObjectType: "BusinessCase",
    schema: closeWonSchema,
    rawArgs: args,
    object: { type: "BusinessCase", id: args.businessCaseId },
    mutate: async (tx, a, rt) => {
      const bc = await tx.findByIdOrThrow<BusinessCaseRow>("BusinessCase", ctx.workspaceId, a.businessCaseId);
      const baseline = await tx.findById<ScenarioRow>("Scenario", ctx.workspaceId, a.baselineScenarioId);
      if (!baseline || baseline.businessCaseId !== bc.id) {
        throw new NotFoundError("Scenario", a.baselineScenarioId);
      }

      const existingRealization = await tx.findFirst<ScenarioRow>("Scenario", ctx.workspaceId, {
        businessCaseId: bc.id,
        kind: "realization",
      });
      if (existingRealization) throw new InvariantError("this business case already has a realization scenario");

      // 1. create the realization scenario
      const realizationId = rt.idGen.next();
      const realization = await tx.create<ScenarioRow>("Scenario", ctx.workspaceId, {
        id: realizationId,
        businessCaseId: bc.id,
        name: "Realization",
        kind: "realization",
        isRealization: true,
      });

      // 2. clone every card of the agreed baseline (with its calc graph) into it
      const cards = await tx.findMany<CardRow>("UseCaseCard", ctx.workspaceId, { scenarioId: baseline.id }, { orderBy: { order: "asc" } });
      for (const card of cards) {
        const newCardId = rt.idGen.next();
        await tx.create("UseCaseCard", ctx.workspaceId, {
          id: newCardId,
          scenarioId: realizationId,
          templateUseCaseId: card.templateUseCaseId,
          templateVersionRef: card.templateVersionRef,
          name: card.name,
          description: card.description,
          valueCategory: card.valueCategory,
          startMonth: card.startMonth,
          endMonth: card.endMonth,
          order: card.order,
        });
        await copyCalculations(tx, ctx.workspaceId, rt, { useCaseCardId: card.id }, newCardId, "projection");
      }

      // 3. advance lifecycle (draft/saved/shared → closed_won → realization_active)
      let lifecycle = bc.lifecycle;
      if (canTransition(lifecycle, "closed_won")) lifecycle = "closed_won";
      if (canTransition(lifecycle, "realization_active")) lifecycle = "realization_active";
      const updatedBc = await tx.updateById<BusinessCaseRow>("BusinessCase", ctx.workspaceId, bc.id, { lifecycle });

      return {
        result: { businessCase: updatedBc, realizationScenario: realization },
        objectId: bc.id,
        events: [
          { type: "business_case.closed_won", entityType: "BusinessCase", entityId: bc.id, payload: { baselineScenarioId: baseline.id } },
          { type: "realization.opened", entityType: "Scenario", entityId: realizationId, payload: { businessCaseId: bc.id, cardCount: cards.length } },
        ],
      };
    },
  }) as Promise<CloseWonResult>;
}

// ── Milestones (CA7) ─────────────────────────────────────────────────
// A realization scenario tracks delivery milestones, grouped global-then-use-case. `scope`
// is "global" (whole rollout) or "use_case" (tied to specific cards via MilestoneUseCase).

const createMilestoneSchema = z.object({
  scenarioId: z.string().min(1),
  name: z.string().min(1),
  scope: z.enum(["global", "use_case"]).default("global"),
  startMonth: z.string().refine(isMonthKey, "startMonth must be YYYY-MM"),
  plannedEndMonth: z.string().refine(isMonthKey, "plannedEndMonth must be YYYY-MM"),
  /** Cards this milestone covers (scope=use_case). Ignored for global milestones. */
  useCaseCardIds: z.array(z.string().min(1)).optional(),
});
export type CreateMilestoneArgs = z.infer<typeof createMilestoneSchema>;

export interface MilestoneRow {
  id: string;
  workspaceId: string;
  scenarioId: string;
  name: string;
  scope: string;
  startMonth: string;
  plannedEndMonth: string;
  endMonth: string | null;
}

export async function createMilestone(ctx: AuthContext, args: CreateMilestoneArgs) {
  return runMutation<CreateMilestoneArgs, MilestoneRow>({
    ctx,
    permission: "edit",
    action: "milestone.create",
    auditObjectType: "Milestone",
    schema: createMilestoneSchema,
    rawArgs: args,
    object: { type: "Scenario", id: args.scenarioId },
    mutate: async (tx, a, rt) => {
      await tx.findByIdOrThrow("Scenario", ctx.workspaceId, a.scenarioId);
      const id = rt.idGen.next();
      const row = await tx.create<MilestoneRow>("Milestone", ctx.workspaceId, {
        id,
        scenarioId: a.scenarioId,
        name: a.name,
        scope: a.scope,
        startMonth: a.startMonth,
        plannedEndMonth: a.plannedEndMonth,
        endMonth: null,
      });
      if (a.scope === "use_case") {
        for (const cardId of a.useCaseCardIds ?? []) {
          // prove the card belongs to this scenario (tenant + parent check)
          const card = await tx.findById<{ scenarioId: string }>("UseCaseCard", ctx.workspaceId, cardId);
          if (!card || card.scenarioId !== a.scenarioId) throw new NotFoundError("UseCaseCard", cardId);
          await tx.createChild("MilestoneUseCase", { milestoneId: id, useCaseCardId: cardId });
        }
      }
      return {
        result: row,
        objectId: id,
        events: [{ type: "milestone.created", entityType: "Milestone", entityId: id, payload: { scenarioId: a.scenarioId, scope: a.scope } }],
      };
    },
  }) as Promise<MilestoneRow>;
}

const completeMilestoneSchema = z.object({
  milestoneId: z.string().min(1),
  /** Actual completion month; omit (or null) to re-open the milestone. */
  endMonth: z.string().refine(isMonthKey, "endMonth must be YYYY-MM").nullable().optional(),
});
export type CompleteMilestoneArgs = z.infer<typeof completeMilestoneSchema>;

/** Toggle a milestone complete (set actual `endMonth`) or re-open it (endMonth=null). */
export async function completeMilestone(ctx: AuthContext, args: CompleteMilestoneArgs) {
  return runMutation<CompleteMilestoneArgs, MilestoneRow>({
    ctx,
    permission: "edit",
    action: "milestone.complete",
    auditObjectType: "Milestone",
    schema: completeMilestoneSchema,
    rawArgs: args,
    object: { type: "Milestone", id: args.milestoneId },
    mutate: async (tx, a) => {
      const existing = await tx.findByIdOrThrow<MilestoneRow>("Milestone", ctx.workspaceId, a.milestoneId);
      const endMonth = a.endMonth === undefined ? existing.plannedEndMonth : a.endMonth;
      const row = await tx.updateById<MilestoneRow>("Milestone", ctx.workspaceId, a.milestoneId, { endMonth });
      return {
        result: row,
        objectId: row.id,
        events: [{ type: "milestone.updated", entityType: "Milestone", entityId: row.id, payload: { endMonth } }],
      };
    },
  }) as Promise<MilestoneRow>;
}

export interface GroupedMilestones {
  /** Whole-rollout milestones first (blueprint Spec 5 U15 grouping order). */
  global: MilestoneRow[];
  /** Then per-card milestones, each with its covered card ids. */
  useCase: (MilestoneRow & { useCaseCardIds: string[] })[];
}

/** List a scenario's milestones grouped global-then-use-case, each group month-ascending. */
export async function listMilestones(ctx: AuthContext, scenarioId: string): Promise<GroupedMilestones> {
  if (!can(ctx, "view")) throw new ForbiddenError("view", "Milestone");
  const rt = getRuntime();
  await rt.repo.findByIdOrThrow("Scenario", ctx.workspaceId, scenarioId);
  const rows = await rt.repo.findMany<MilestoneRow>("Milestone", ctx.workspaceId, { scenarioId }, { orderBy: { startMonth: "asc" } });
  const global = rows.filter((m) => m.scope === "global");
  const useCaseBase = rows.filter((m) => m.scope !== "global");
  const useCase: (MilestoneRow & { useCaseCardIds: string[] })[] = [];
  for (const m of useCaseBase) {
    const links = await rt.repo.findManyChild<{ useCaseCardId: string }>("MilestoneUseCase", { milestoneId: m.id });
    useCase.push({ ...m, useCaseCardIds: links.map((l) => l.useCaseCardId) });
  }
  return { global, useCase };
}

// ── Realization view read model (CA7 UI) ─────────────────────────────
export interface RealizationMetric {
  /** The ImprovementMetric CalcInput measurements attach to. */
  calcInputId: string;
  refName: string;
  displayName: string;
  type: string;
  measurements: { month: string; value: number; source: string }[];
}
export interface RealizationCard {
  cardId: string;
  name: string;
  valueCategory: string;
  order: number;
  converted: boolean;
  metrics: RealizationMetric[];
  /** For a not-yet-converted card: the projection calc + its driver, offered to ConversionDialog. */
  conversion?: { calculationId: string; calcName: string; driverName: string };
}
export interface RealizationView {
  scenario: ScenarioRow;
  cards: RealizationCard[];
  summary: ScenarioSummaryData;
  milestones: GroupedMilestones;
}

interface CalcRow2 { id: string; mode: string; name: string }
interface InputRow2 { id: string; refName: string; displayName: string; type: string; category: string | null; valueMode: string; highlighted: boolean }

/** Aggregate everything the realization canvas needs for a scenario in one read. */
export async function getRealizationView(ctx: AuthContext, scenarioId: string): Promise<RealizationView> {
  if (!can(ctx, "view")) throw new ForbiddenError("view", "Scenario");
  const rt = getRuntime();
  const scenario = await rt.repo.findByIdOrThrow<ScenarioRow>("Scenario", ctx.workspaceId, scenarioId);
  const cardRows = await rt.repo.findMany<{ id: string; name: string; valueCategory: string; order: number }>(
    "UseCaseCard",
    ctx.workspaceId,
    { scenarioId },
    { orderBy: { order: "asc" } },
  );

  const cards: RealizationCard[] = [];
  for (const card of cardRows) {
    const calcs = await rt.repo.findMany<CalcRow2>("Calculation", ctx.workspaceId, { useCaseCardId: card.id });
    const converted = calcs.some((c) => c.mode === "tracking");
    const metrics: RealizationMetric[] = [];
    for (const calc of calcs.filter((c) => c.mode === "tracking")) {
      const inputs = await rt.repo.findMany<InputRow2>("CalcInput", ctx.workspaceId, { calculationId: calc.id });
      const improvement = inputs.find((i) => i.category === "ImprovementMetric" || i.valueMode === "timeseries");
      if (!improvement) continue;
      const measurements = await rt.repo.findMany<{ month: string; value: number; source: string }>(
        "Measurement",
        ctx.workspaceId,
        { calcInputId: improvement.id },
        { orderBy: { month: "asc" } },
      );
      metrics.push({
        calcInputId: improvement.id,
        refName: improvement.refName,
        displayName: improvement.displayName,
        type: improvement.type,
        measurements,
      });
    }
    let conversion: RealizationCard["conversion"];
    if (!converted) {
      const projCalc = calcs.find((c) => c.mode === "projection");
      if (projCalc) {
        const inputs = await rt.repo.findMany<InputRow2>("CalcInput", ctx.workspaceId, { calculationId: projCalc.id });
        const driver = inputs.find((i) => i.highlighted) ?? inputs[0];
        if (driver) conversion = { calculationId: projCalc.id, calcName: projCalc.name, driverName: driver.displayName };
      }
    }
    cards.push({ cardId: card.id, name: card.name, valueCategory: card.valueCategory, order: card.order, converted, metrics, conversion });
  }

  const summary = await computeScenarioSummaryData(rt.repo, ctx.workspaceId, scenarioId);
  const milestones = await listMilestones(ctx, scenarioId);
  return { scenario, cards, summary, milestones };
}

// ── Portfolio roll-up (CA7 /realization) ─────────────────────────────
export interface PortfolioRow {
  businessCaseId: string;
  businessCaseName: string;
  scenarioId: string;
  currency: string;
  realizedToDateMinor: number;
  estimatedToDateMinor: number;
  /** realized / estimated, as a percentage (null when nothing estimated yet). */
  attainmentPct: number | null;
  useCaseCount: number;
}
export interface PortfolioSummary {
  rows: PortfolioRow[];
  totalRealizedMinor: number;
  totalEstimatedMinor: number;
}

/**
 * Every business case with an active realization scenario, rolled up for the portfolio page.
 * Uses the persisted `ValueSummary` when present (cheap), else computes on the fly, so the page is
 * correct even before the outbox has swept.
 */
export async function getPortfolioSummary(ctx: AuthContext): Promise<PortfolioSummary> {
  if (!can(ctx, "view")) throw new ForbiddenError("view", "Scenario");
  const rt = getRuntime();
  const scenarios = await rt.repo.findMany<ScenarioRow>("Scenario", ctx.workspaceId, { kind: "realization" });

  const rows: PortfolioRow[] = [];
  let totalRealizedMinor = 0;
  let totalEstimatedMinor = 0;

  for (const s of scenarios) {
    const bc = await rt.repo.findById<BusinessCaseRow>("BusinessCase", ctx.workspaceId, s.businessCaseId);
    if (!bc) continue;
    const persisted = await rt.repo.findFirstChild<{ realizedToDateMinor: number; estimatedToDateMinor: number }>(
      "ValueSummary",
      { scenarioId: s.id },
    );
    const data = persisted ?? (await computeScenarioSummaryData(rt.repo, ctx.workspaceId, s.id));
    const cardCount = await rt.repo.count("UseCaseCard", ctx.workspaceId, { scenarioId: s.id });

    totalRealizedMinor += data.realizedToDateMinor;
    totalEstimatedMinor += data.estimatedToDateMinor;
    rows.push({
      businessCaseId: bc.id,
      businessCaseName: bc.name,
      scenarioId: s.id,
      currency: bc.currency,
      realizedToDateMinor: data.realizedToDateMinor,
      estimatedToDateMinor: data.estimatedToDateMinor,
      attainmentPct: data.estimatedToDateMinor > 0 ? Math.round((data.realizedToDateMinor / data.estimatedToDateMinor) * 100) : null,
      useCaseCount: cardCount,
    });
  }

  rows.sort((a, b) => b.realizedToDateMinor - a.realizedToDateMinor);
  return { rows, totalRealizedMinor, totalEstimatedMinor };
}
