/**
 * AgentOrchestrator (Spec 4 §6.2, §7.3, §9.2). The non-bypassable pipeline:
 *
 *   plan → VALIDATE (tool allowlist + per-tool Zod + every value sourced)
 *        → read tools execute immediately
 *        → write tools STAGE via services dryRun → StagedChange (forward + inverse + guardrail ⚠)
 *
 * The validation gate (§9.2) is the load-bearing safety control: a plan naming a non-allowlisted
 * tool, or carrying a proposedValue with no `source`, is REJECTED before any card renders (NC3).
 * Guardrail breaches attach a ⚠ warning but never hard-block — the change still stages and still
 * requires human approval (§6.3). Nothing here persists; agentService owns the DB rows + approve/undo.
 */

import { can, type AuthContext } from "../auth/types";
import { ForbiddenError } from "../services/errors";
import { getRuntime } from "../services/runtime";
import { evaluateCalc, type CalcGraphSpec } from "../formula";
import { roiMultiple, guardrailFlag } from "../valuation/roi";
import { executeAgentCommand, invertCommand, type AgentCommand, type CommandOutcome } from "../services/agentCommands";
import { TOOL_CATALOG, isAllowlisted, toolDescriptor } from "./tools";
import type { AgentPlan, ContextBundle, PlanProposedValue, PlanToolCall } from "./types";

// ── validation gate ──────────────────────────────────────────────────
export interface PlanValidationOk {
  ok: true;
  toolCalls: PlanToolCall[];
  proposedValues: PlanProposedValue[];
  message: string;
}
export interface PlanValidationError {
  ok: false;
  reason: string;
  detail: string;
}
export type PlanValidationResult = PlanValidationOk | PlanValidationError;

/**
 * Validate a raw plan against the allowlist + per-tool Zod + the mandatory-source rule (NC3).
 * Returns a discriminated result — callers surface a rejection as "the assistant produced an
 * invalid response" and NEVER apply it.
 */
export function validatePlan(plan: AgentPlan): PlanValidationResult {
  // NC3: every proposed value must carry a non-empty source.
  for (const v of plan.proposedValues) {
    if (!v.source || v.source.trim() === "") {
      return { ok: false, reason: "unsourced_value", detail: `proposed value for "${v.path}" has no source` };
    }
  }
  // Tool allowlist + per-tool arg schema.
  for (const call of plan.toolCalls) {
    if (!isAllowlisted(call.tool)) {
      return { ok: false, reason: "tool_not_allowlisted", detail: `tool "${call.tool}" is not in the VE-agent allowlist` };
    }
    const desc = toolDescriptor(call.tool)!;
    const parsed = desc.argsSchema.safeParse(call.args);
    if (!parsed.success) {
      return { ok: false, reason: "invalid_tool_args", detail: `args for "${call.tool}" failed validation` };
    }
  }
  return { ok: true, toolCalls: plan.toolCalls, proposedValues: plan.proposedValues, message: plan.message };
}

// ── read-tool execution ──────────────────────────────────────────────
/** Execute a read tool immediately against the already-retrieved bundle (no mutation). */
export function executeReadTool(call: PlanToolCall, bundle: ContextBundle): unknown {
  switch (call.tool) {
    case "context.read":
      return bundle.dealChunks.map((c) => ({ ref: c.ref, provenance: c.provenance, trusted: c.trusted }));
    case "case.get":
      return { businessCaseId: bundle.businessCaseId, scenarioId: bundle.scenarioId, inputCount: bundle.caseInputs.length };
    case "framework.browse":
      return bundle.frameworkUseCases.map((u) => ({ id: u.id, name: u.name }));
    case "globals.list":
      return bundle.globalInputs.map((g) => ({ id: g.id, name: g.name, value: g.value }));
    case "usecase.suggest":
      return bundle.frameworkUseCases.map((u) => ({ id: u.id, name: u.name, tags: u.propertyTags }));
    default:
      return null;
  }
}

// ── guardrail ROI over the PROPOSED scenario state ───────────────────
interface CardRow { id: string }
interface CalcRow { id: string }
interface InputRow { id: string; refName: string; type: string; valueNumber: number | null; valueMinor: number | null; globalInputId: string | null; defaultValue: number | null }
interface SubRow { refName: string; ast: unknown }
interface TotRow { refName: string; ast: unknown }
interface GlobalRow { valueNumber: number | null; valueMinor: number | null; type: string }
interface FeeRow { feeType: string; yearValuesJson: number[] }

/** Resolve a leaf input's numeric value, honoring an optional {calcInputId → value} override. */
async function resolveInputValue(input: InputRow, overrides: Map<string, number>, workspaceId: string): Promise<number> {
  if (overrides.has(input.id)) return overrides.get(input.id)!;
  if (input.valueMinor !== null) return input.valueMinor;
  if (input.valueNumber !== null) return input.valueNumber;
  if (input.globalInputId) {
    const g = await getRuntime().repo.findById<GlobalRow>("GlobalInput", workspaceId, input.globalInputId);
    if (g) return (g.type === "Currency" ? g.valueMinor : g.valueNumber) ?? 0;
  }
  return input.defaultValue ?? 0;
}

/**
 * Compute the scenario's ROI over the committed state PLUS an optional set of proposed input
 * overrides (so a staged fill is evaluated against the guardrail before it is applied). Uses CA4's
 * evaluator for every calc — no `eval`, deterministic.
 */
export async function computeScenarioRoi(
  ctx: AuthContext,
  scenarioId: string,
  overrides: Map<string, number> = new Map(),
): Promise<{ roi: number | null; benefitMinor: number; investmentMinor: number }> {
  const repo = getRuntime().repo;
  const ws = ctx.workspaceId;
  const cards = await repo.findMany<CardRow>("UseCaseCard", ws, { scenarioId });
  let benefit = 0;
  for (const card of cards) {
    const calcs = await repo.findMany<CalcRow>("Calculation", ws, { useCaseCardId: card.id });
    for (const calc of calcs) {
      const inputs = await repo.findMany<InputRow>("CalcInput", ws, { calculationId: calc.id });
      const subtotals = await repo.findManyChild<SubRow>("Subtotal", { calculationId: calc.id });
      const totals = await repo.findManyChild<TotRow>("Total", { calculationId: calc.id });
      const scope: Record<string, number> = {};
      for (const inp of inputs) scope[inp.refName] = await resolveInputValue(inp, overrides, ws);
      const spec: CalcGraphSpec = {
        inputRefs: inputs.map((i) => i.refName),
        subtotals: subtotals.map((s) => ({ refName: s.refName, ast: s.ast as CalcGraphSpec["subtotals"][number]["ast"] })),
        totals: totals.map((t) => ({ refName: t.refName, ast: t.ast as CalcGraphSpec["totals"][number]["ast"] })),
      };
      try {
        const res = evaluateCalc(spec, scope);
        for (const t of totals) benefit += res.totals[t.refName] ?? 0;
      } catch {
        // A malformed calc contributes 0 rather than crashing the guardrail check.
      }
    }
  }
  const investment = await repo.findFirstChild<{ id: string }>("Investment", { scenarioId });
  let investMinor = 0;
  if (investment) {
    const fees = await repo.findManyChild<FeeRow>("InvestmentFee", { investmentId: investment.id });
    for (const fee of fees) {
      if (fee.feeType === "recurring") investMinor += Array.isArray(fee.yearValuesJson) ? fee.yearValuesJson[0] ?? 0 : 0;
    }
  }
  return { roi: roiMultiple(benefit, investMinor), benefitMinor: benefit, investmentMinor: investMinor };
}

// ── staging ──────────────────────────────────────────────────────────
export interface StagedChange {
  kind: string;
  targetRef: string;
  forwardCommand: AgentCommand;
  inverseCommand: AgentCommand;
  diffSummary: { before: Record<string, unknown> | null; after: Record<string, unknown> | null };
  provenance: PlanProposedValue[];
  warnings: string[];
}

/** Map a validated WRITE tool call to an AgentCommand (returns null for read tools). */
export function toolCallToCommand(bundle: ContextBundle, call: PlanToolCall): AgentCommand | null {
  const desc = TOOL_CATALOG[call.tool];
  if (!desc || desc.mode !== "write") return null;
  const args = call.args as Record<string, unknown>;
  switch (call.tool) {
    case "hypothesis.draft":
      return {
        op: "set_hypothesis",
        businessCaseId: bundle.businessCaseId,
        templateKind: (args.templateKind as string) ?? null,
        priorities: args.priorities as string,
        challenges: args.challenges as string,
        futureState: args.futureState as string,
        generatedBy: "mock",
      };
    case "usecase.add":
      return {
        op: "add_use_case_card",
        scenarioId: bundle.scenarioId,
        templateUseCaseId: args.templateUseCaseId as string,
        order: (args.order as number) ?? 0,
      };
    case "input.propose_fill":
      return {
        op: "set_calc_input",
        calcInputId: args.calcInputId as string,
        valueNumber: (args.valueNumber as number) ?? null,
        valueMinor: (args.valueMinor as number) ?? null,
        source: (args.source as string) ?? null,
        assumption: args.assumption as boolean,
      };
    default:
      return null;
  }
}

/**
 * Stage every write tool call in a validated plan: run each command in DRY-RUN to compute effects
 * + pre-image, build the inverse, and attach guardrail ⚠ warnings. Read tools are executed but not
 * staged. Returns the staged changes for agentService to persist as ProposedChange rows.
 */
export async function stagePlan(
  ctx: AuthContext,
  bundle: ContextBundle,
  validated: PlanValidationOk,
): Promise<{ staged: StagedChange[]; reads: Record<string, unknown> }> {
  if (!can(ctx, "view")) throw new ForbiddenError("view", "BusinessCase");
  const reads: Record<string, unknown> = {};
  const staged: StagedChange[] = [];

  for (const call of validated.toolCalls) {
    const desc = TOOL_CATALOG[call.tool];
    if (!desc) continue;
    if (desc.mode === "read") {
      reads[call.tool] = executeReadTool(call, bundle);
      continue;
    }
    const command = toolCallToCommand(bundle, call);
    if (!command) continue;

    const outcome: CommandOutcome = await executeAgentCommand(ctx, command, { dryRun: true });
    const inverse = invertCommand(command, outcome);

    // Guardrail evaluation for input fills (proposed value applied as an override).
    const warnings: string[] = [];
    if (command.op === "set_calc_input" && bundle.guardrail) {
      const proposedValue = command.valueMinor ?? command.valueNumber;
      if (proposedValue !== null && proposedValue !== undefined) {
        const overrides = new Map<string, number>([[command.calcInputId, proposedValue]]);
        const { roi } = await computeScenarioRoi(ctx, bundle.scenarioId, overrides);
        if (guardrailFlag(roi, bundle.guardrail)) {
          warnings.push(
            `⚠ ROI would be ${roi === null ? "—" : roi.toFixed(1)}x — outside your guardrail band (${bundle.guardrail.minRoi ?? "—"}x–${bundle.guardrail.maxRoi ?? "—"}x). Review before applying.`,
          );
        }
      }
    }

    const provenance = validated.proposedValues.filter((v) => matchesTarget(v, command));
    staged.push({
      kind: call.tool,
      targetRef: commandTargetRef(command),
      forwardCommand: command,
      inverseCommand: inverse,
      diffSummary: { before: outcome.before, after: outcome.after },
      provenance,
      warnings,
    });
  }

  return { staged, reads };
}

function commandTargetRef(command: AgentCommand): string {
  switch (command.op) {
    case "set_calc_input":
      return command.calcInputId;
    case "add_use_case_card":
      return command.templateUseCaseId;
    case "set_hypothesis":
      return command.businessCaseId;
    case "delete_use_case_card":
      return command.cardId;
    case "delete_hypothesis":
      return command.hypothesisId;
  }
}

function matchesTarget(value: PlanProposedValue, command: AgentCommand): boolean {
  if (command.op === "set_calc_input") return value.path === command.calcInputId;
  if (command.op === "set_hypothesis") return value.path.startsWith("hypothesis.");
  return false;
}
