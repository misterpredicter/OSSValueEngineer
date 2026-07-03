/**
 * Agent write commands (CA11-owned). These are the ONLY mutations the VE agent can stage. Each is
 * a first-class kernel mutation (authorize → validate → tx → DomainEvent → audit), so the
 * "service layer is the only writer" rule holds and every agent write is dry-run-able + audited.
 *
 * Each command's `mutate` captures the exact PRE-IMAGE (`before`) and result (`after`), so the
 * orchestrator can synthesize a symmetric inverse command for undo (Spec 4 §6.4, §7.3). Reads +
 * cross-tenant scoping are enforced inside the kernel/TenantRepo, so an agent inherits exactly
 * the invoking user's ACLs (R3) — an injected instruction cannot reach another tenant's rows (404).
 */

import { z } from "zod";
import { runMutation, isProposedChange, type ProposedChange } from "./kernel";
import type { AuthContext } from "../auth/types";
import { NotFoundError } from "./errors";
import { copyCalculations } from "./_copy";

// ── Command algebra ──────────────────────────────────────────────────
export type AgentCommand =
  | { op: "set_calc_input"; calcInputId: string; valueNumber: number | null; valueMinor: number | null; source: string | null; assumption: boolean }
  | { op: "add_use_case_card"; scenarioId: string; templateUseCaseId: string; order: number }
  | { op: "delete_use_case_card"; cardId: string }
  | { op: "set_hypothesis"; businessCaseId: string; templateKind: string | null; priorities: string; challenges: string; futureState: string; generatedBy: string }
  | { op: "delete_hypothesis"; hypothesisId: string; businessCaseId: string };

export interface CommandOutcome<T = unknown> {
  result: T;
  /** Pre-image captured inside the transaction (null for create ops). */
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  warnings: string[];
  objectId: string;
}

interface CalcInputRow {
  id: string;
  workspaceId: string;
  valueNumber: number | null;
  valueMinor: number | null;
  source: string | null;
  assumption: boolean;
}
interface HypothesisRow {
  id: string;
  businessCaseId: string;
  templateKind: string | null;
  priorities: string;
  challenges: string;
  futureState: string;
  generatedBy: string;
}
interface CardRow {
  id: string;
  workspaceId: string;
  scenarioId: string;
  templateUseCaseId: string;
  templateVersionRef: number;
  name: string;
  description: string | null;
  valueCategory: string;
  order: number;
}

const setCalcInputSchema = z.object({
  op: z.literal("set_calc_input"),
  calcInputId: z.string().min(1),
  valueNumber: z.number().nullable(),
  valueMinor: z.number().int().nullable(),
  source: z.string().nullable(),
  assumption: z.boolean(),
});

const addCardSchema = z.object({
  op: z.literal("add_use_case_card"),
  scenarioId: z.string().min(1),
  templateUseCaseId: z.string().min(1),
  order: z.number().int().min(0),
});

const deleteCardSchema = z.object({ op: z.literal("delete_use_case_card"), cardId: z.string().min(1) });

const setHypothesisSchema = z.object({
  op: z.literal("set_hypothesis"),
  businessCaseId: z.string().min(1),
  templateKind: z.string().nullable(),
  priorities: z.string().min(1),
  challenges: z.string().min(1),
  futureState: z.string().min(1),
  generatedBy: z.string().min(1),
});

const deleteHypothesisSchema = z.object({
  op: z.literal("delete_hypothesis"),
  hypothesisId: z.string().min(1),
  businessCaseId: z.string().min(1),
});

/**
 * Execute one agent command. `opts.dryRun` stages (rolls back, returns computed effects); the
 * default persists. The return shape is uniform across dry-run and real so the orchestrator can
 * stage, then re-run the identical command on approve/undo.
 */
export async function executeAgentCommand(
  ctx: AuthContext,
  command: AgentCommand,
  opts: { dryRun?: boolean } = {},
): Promise<CommandOutcome> {
  switch (command.op) {
    case "set_calc_input":
      return runSetCalcInput(ctx, command, opts);
    case "add_use_case_card":
      return runAddCard(ctx, command, opts);
    case "delete_use_case_card":
      return runDeleteCard(ctx, command, opts);
    case "set_hypothesis":
      return runSetHypothesis(ctx, command, opts);
    case "delete_hypothesis":
      return runDeleteHypothesis(ctx, command, opts);
  }
}

/**
 * Build the inverse of a command from its outcome's pre-image. Symmetric ops (set_calc_input,
 * set_hypothesis) invert to a set-back; create ops invert to a delete; delete ops invert to a
 * recreate. Computed at apply time from the REAL pre-image so undo restores the exact row.
 */
export function invertCommand(command: AgentCommand, outcome: CommandOutcome): AgentCommand {
  switch (command.op) {
    case "set_calc_input": {
      const b = outcome.before as unknown as CalcInputRow;
      return {
        op: "set_calc_input",
        calcInputId: command.calcInputId,
        valueNumber: b.valueNumber,
        valueMinor: b.valueMinor,
        source: b.source,
        assumption: b.assumption,
      };
    }
    case "add_use_case_card": {
      const a = outcome.after as unknown as CardRow;
      return { op: "delete_use_case_card", cardId: a.id };
    }
    case "delete_use_case_card": {
      const b = outcome.before as unknown as CardRow;
      return { op: "add_use_case_card", scenarioId: b.scenarioId, templateUseCaseId: b.templateUseCaseId, order: b.order };
    }
    case "set_hypothesis": {
      const b = outcome.before as unknown as HypothesisRow | null;
      if (b) {
        return {
          op: "set_hypothesis",
          businessCaseId: command.businessCaseId,
          templateKind: b.templateKind,
          priorities: b.priorities,
          challenges: b.challenges,
          futureState: b.futureState,
          generatedBy: b.generatedBy,
        };
      }
      const a = outcome.after as unknown as HypothesisRow;
      return { op: "delete_hypothesis", hypothesisId: a.id, businessCaseId: command.businessCaseId };
    }
    case "delete_hypothesis": {
      const b = outcome.before as unknown as HypothesisRow;
      return {
        op: "set_hypothesis",
        businessCaseId: b.businessCaseId,
        templateKind: b.templateKind,
        priorities: b.priorities,
        challenges: b.challenges,
        futureState: b.futureState,
        generatedBy: b.generatedBy,
      };
    }
  }
}

// ── op implementations ───────────────────────────────────────────────
function unwrap(v: CommandOutcome | ProposedChange<CommandOutcome>): CommandOutcome {
  return isProposedChange(v) ? v.result : v;
}

async function runSetCalcInput(ctx: AuthContext, cmd: Extract<AgentCommand, { op: "set_calc_input" }>, opts: { dryRun?: boolean }): Promise<CommandOutcome> {
  const out = await runMutation<z.infer<typeof setCalcInputSchema>, CommandOutcome>(
    {
      ctx,
      permission: "edit",
      action: "agent.set_calc_input",
      auditObjectType: "CalcInput",
      schema: setCalcInputSchema,
      rawArgs: cmd,
      object: { type: "CalcInput", id: cmd.calcInputId },
      mutate: async (tx, a) => {
        const before = await tx.findByIdOrThrow<CalcInputRow>("CalcInput", ctx.workspaceId, a.calcInputId);
        const after = await tx.updateById<CalcInputRow>("CalcInput", ctx.workspaceId, a.calcInputId, {
          valueNumber: a.valueNumber,
          valueMinor: a.valueMinor,
          source: a.source,
          assumption: a.assumption,
        });
        const outcome: CommandOutcome = {
          result: after,
          before: { valueNumber: before.valueNumber, valueMinor: before.valueMinor, source: before.source, assumption: before.assumption },
          after: { valueNumber: after.valueNumber, valueMinor: after.valueMinor, source: after.source, assumption: after.assumption },
          warnings: [],
          objectId: a.calcInputId,
        };
        return { result: outcome, objectId: a.calcInputId, events: [{ type: "calc_input.value_set", entityType: "CalcInput", entityId: a.calcInputId, payload: { source: a.source, assumption: a.assumption } }] };
      },
    },
    opts,
  );
  return unwrap(out);
}

async function runAddCard(ctx: AuthContext, cmd: Extract<AgentCommand, { op: "add_use_case_card" }>, opts: { dryRun?: boolean }): Promise<CommandOutcome> {
  const out = await runMutation<z.infer<typeof addCardSchema>, CommandOutcome>(
    {
      ctx,
      permission: "edit",
      action: "agent.add_use_case_card",
      auditObjectType: "UseCaseCard",
      schema: addCardSchema,
      rawArgs: cmd,
      mutate: async (tx, a, rt) => {
        await tx.findByIdOrThrow("Scenario", ctx.workspaceId, a.scenarioId);
        const fw = await tx.findFirst<{ id: string }>("ValueFramework", ctx.workspaceId);
        if (!fw) throw new NotFoundError("ValueFramework");
        const template = await tx.findFirstChild<{ id: string; name: string; description: string | null; valueCategory: string; version: number }>(
          "UseCaseTemplate",
          { id: a.templateUseCaseId, frameworkId: fw.id },
        );
        if (!template) throw new NotFoundError("UseCaseTemplate", a.templateUseCaseId);
        const cardId = rt.idGen.next();
        const card = await tx.create<CardRow>("UseCaseCard", ctx.workspaceId, {
          id: cardId,
          scenarioId: a.scenarioId,
          templateUseCaseId: template.id,
          templateVersionRef: template.version,
          name: template.name,
          description: template.description,
          valueCategory: template.valueCategory,
          order: a.order,
        });
        await copyCalculations(tx, ctx.workspaceId, rt, { useCaseId: template.id }, cardId, "projection");
        const outcome: CommandOutcome = { result: card, before: null, after: { ...card }, warnings: [], objectId: cardId };
        return { result: outcome, objectId: cardId, events: [{ type: "use_case_card.created", entityType: "UseCaseCard", entityId: cardId, payload: { scenarioId: a.scenarioId, templateUseCaseId: template.id } }] };
      },
    },
    opts,
  );
  return unwrap(out);
}

async function runDeleteCard(ctx: AuthContext, cmd: Extract<AgentCommand, { op: "delete_use_case_card" }>, opts: { dryRun?: boolean }): Promise<CommandOutcome> {
  const out = await runMutation<z.infer<typeof deleteCardSchema>, CommandOutcome>(
    {
      ctx,
      permission: "edit",
      action: "agent.delete_use_case_card",
      auditObjectType: "UseCaseCard",
      schema: deleteCardSchema,
      rawArgs: cmd,
      object: { type: "UseCaseCard", id: cmd.cardId },
      mutate: async (tx, a) => {
        const before = await tx.findByIdOrThrow<CardRow>("UseCaseCard", ctx.workspaceId, a.cardId);
        // Tear down the copied calc graph (children keyed by calculationId).
        const calcs = await tx.findMany<{ id: string }>("Calculation", ctx.workspaceId, { useCaseCardId: a.cardId });
        for (const calc of calcs) {
          const inputs = await tx.findMany<{ id: string }>("CalcInput", ctx.workspaceId, { calculationId: calc.id });
          for (const inp of inputs) await tx.deleteById("CalcInput", ctx.workspaceId, inp.id);
          await tx.deleteManyChild("Subtotal", { calculationId: calc.id });
          await tx.deleteManyChild("Total", { calculationId: calc.id });
          await tx.deleteById("Calculation", ctx.workspaceId, calc.id);
        }
        await tx.deleteById("UseCaseCard", ctx.workspaceId, a.cardId);
        const outcome: CommandOutcome = { result: before, before: { ...before }, after: null, warnings: [], objectId: a.cardId };
        return { result: outcome, objectId: a.cardId, events: [{ type: "use_case_card.deleted", entityType: "UseCaseCard", entityId: a.cardId, payload: {} }] };
      },
    },
    opts,
  );
  return unwrap(out);
}

async function runSetHypothesis(ctx: AuthContext, cmd: Extract<AgentCommand, { op: "set_hypothesis" }>, opts: { dryRun?: boolean }): Promise<CommandOutcome> {
  const out = await runMutation<z.infer<typeof setHypothesisSchema>, CommandOutcome>(
    {
      ctx,
      permission: "edit",
      action: "agent.set_hypothesis",
      auditObjectType: "ValueHypothesis",
      schema: setHypothesisSchema,
      rawArgs: cmd,
      object: { type: "BusinessCase", id: cmd.businessCaseId },
      mutate: async (tx, a, rt) => {
        await tx.findByIdOrThrow("BusinessCase", ctx.workspaceId, a.businessCaseId);
        const before = await tx.findFirstChild<HypothesisRow>("ValueHypothesis", { businessCaseId: a.businessCaseId });
        let row: HypothesisRow;
        if (before) {
          row = await tx.updateChild<HypothesisRow>("ValueHypothesis", { id: before.id }, {
            templateKind: a.templateKind,
            priorities: a.priorities,
            challenges: a.challenges,
            futureState: a.futureState,
            generatedBy: a.generatedBy,
          });
        } else {
          row = await tx.createChild<HypothesisRow>("ValueHypothesis", {
            id: rt.idGen.next(),
            businessCaseId: a.businessCaseId,
            templateKind: a.templateKind,
            priorities: a.priorities,
            challenges: a.challenges,
            futureState: a.futureState,
            generatedBy: a.generatedBy,
          });
        }
        const outcome: CommandOutcome = { result: row, before: before ? { ...before } : null, after: { ...row }, warnings: [], objectId: row.id };
        return { result: outcome, objectId: row.id, events: [{ type: "value_hypothesis.set", entityType: "ValueHypothesis", entityId: row.id, payload: { businessCaseId: a.businessCaseId } }] };
      },
    },
    opts,
  );
  return unwrap(out);
}

async function runDeleteHypothesis(ctx: AuthContext, cmd: Extract<AgentCommand, { op: "delete_hypothesis" }>, opts: { dryRun?: boolean }): Promise<CommandOutcome> {
  const out = await runMutation<z.infer<typeof deleteHypothesisSchema>, CommandOutcome>(
    {
      ctx,
      permission: "edit",
      action: "agent.delete_hypothesis",
      auditObjectType: "ValueHypothesis",
      schema: deleteHypothesisSchema,
      rawArgs: cmd,
      object: { type: "BusinessCase", id: cmd.businessCaseId },
      mutate: async (tx, a) => {
        await tx.findByIdOrThrow("BusinessCase", ctx.workspaceId, a.businessCaseId);
        const before = await tx.findFirstChild<HypothesisRow>("ValueHypothesis", { id: a.hypothesisId, businessCaseId: a.businessCaseId });
        if (!before) throw new NotFoundError("ValueHypothesis", a.hypothesisId);
        await tx.deleteChild("ValueHypothesis", { id: a.hypothesisId });
        const outcome: CommandOutcome = { result: before, before: { ...before }, after: null, warnings: [], objectId: a.hypothesisId };
        return { result: outcome, objectId: a.hypothesisId, events: [{ type: "value_hypothesis.deleted", entityType: "ValueHypothesis", entityId: a.hypothesisId, payload: {} }] };
      },
    },
    opts,
  );
  return unwrap(out);
}
