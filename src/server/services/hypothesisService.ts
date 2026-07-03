/**
 * hypothesisService (CA11). `generateValueHypothesis` is the golden-path `generate_value_hypothesis`
 * step: a deterministic, mock-first, qualitative priorities/challenges/future-state narrative built
 * from the deal context + framework, BEFORE any ROI math (Spec 4 C4, US-AE-4).
 *
 * It is callable TWO ways with identical output:
 *   1. directly (this function) — the golden path persists the hypothesis immediately, and
 *   2. via the agent `draft_hypothesis` intent — the same deterministic plan is STAGED as a
 *      ProposedChange behind the approval card (agentService).
 *
 * Determinism: the narrative comes from the MockProvider's algorithmic generator (no Date.now /
 * Math.random); persistence runs through the audited kernel command `set_hypothesis`.
 */

import { z } from "zod";
import { can, type AuthContext } from "../auth/types";
import { ForbiddenError, NotFoundError, ValidationError } from "./errors";
import { getRuntime } from "./runtime";
import { executeAgentCommand } from "./agentCommands";
import { retrieveContext } from "../ai/contextRetriever";
import { generatePlanDeterministic } from "../ai/mockProvider";
import { requestSignature } from "../ai/signature";

export interface GenerateHypothesisArgs {
  businessCaseId: string;
  templateKind?: string;
  /** Optional structured context CA11's retriever assembles (deal notes, transcript refs). */
  contextHint?: string;
}

export interface ValueHypothesisResult {
  id: string;
  businessCaseId: string;
  templateKind: string | null;
  priorities: string;
  challenges: string;
  futureState: string;
  generatedBy: string;
}

const argsSchema = z.object({
  businessCaseId: z.string().min(1),
  templateKind: z.string().optional(),
  contextHint: z.string().optional(),
});

interface ScenarioRow { id: string; kind: string }

/**
 * Generate (and persist) a value hypothesis. Direct golden-path call: applies immediately.
 * Throws NotFound if the case/scenario is missing; Forbidden without edit permission.
 */
export async function generateValueHypothesis(
  ctx: AuthContext,
  args: GenerateHypothesisArgs,
): Promise<ValueHypothesisResult> {
  if (!can(ctx, "edit")) throw new ForbiddenError("edit", "BusinessCase");
  const parsed = argsSchema.safeParse(args);
  if (!parsed.success) throw new ValidationError("invalid generateValueHypothesis args", parsed.error.flatten());
  const { businessCaseId, templateKind } = parsed.data;

  const rt = getRuntime();
  await rt.repo.findByIdOrThrow("BusinessCase", ctx.workspaceId, businessCaseId);
  const scenarios = await rt.repo.findMany<ScenarioRow>("Scenario", ctx.workspaceId, { businessCaseId }, { orderBy: { id: "asc" } });
  const scenario = scenarios.find((s) => s.kind === "baseline") ?? scenarios[0];
  if (!scenario) throw new NotFoundError("Scenario");

  const bundle = await retrieveContext(ctx, businessCaseId, scenario.id);
  const message = args.contextHint ?? "Draft a value hypothesis for this account.";
  // Deterministic mock plan for the draft_hypothesis intent (signature reserved for fixture parity).
  void requestSignature("draft_hypothesis", message, bundle);
  const plan = generatePlanDeterministic({
    intent: "draft_hypothesis",
    businessCaseId,
    userMessage: message,
    signature: "",
    context: bundle,
  });

  const draft = plan.toolCalls.find((t) => t.tool === "hypothesis.draft");
  if (!draft) throw new NotFoundError("hypothesis draft");
  const dargs = draft.args as { priorities: string; challenges: string; futureState: string };

  const outcome = await executeAgentCommand(ctx, {
    op: "set_hypothesis",
    businessCaseId,
    templateKind: templateKind ?? "value_hypothesis",
    priorities: dargs.priorities,
    challenges: dargs.challenges,
    futureState: dargs.futureState,
    generatedBy: "mock",
  });

  const row = outcome.result as ValueHypothesisResult;
  return {
    id: row.id,
    businessCaseId,
    templateKind: row.templateKind ?? templateKind ?? "value_hypothesis",
    priorities: row.priorities,
    challenges: row.challenges,
    futureState: row.futureState,
    generatedBy: row.generatedBy,
  };
}
