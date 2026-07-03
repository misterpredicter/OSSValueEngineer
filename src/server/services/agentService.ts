/**
 * agentService (CA11) — the service-layer facade for the VE agent. The four transports (UI, REST,
 * MCP, agent route handlers) call these; none reach the provider or Prisma directly.
 *
 * The loop (Spec 4 §6.2): start a session (single active per case, v1 lock) → send a message
 * (retrieve context → provider plan → VALIDATE → stage writes as ProposedChange rows) → approve
 * (run the same command for real, re-checking can()/guardrails, store the authoritative inverse) →
 * reject (discard) → undo (run the last approved change's inverse). Every applied/undone write goes
 * through the audited kernel via `executeAgentCommand`; unsourced or non-allowlisted plans never
 * persist (NC1–NC3).
 */

import { z } from "zod";
import { can, type AuthContext } from "../auth/types";
import { ForbiddenError, InvariantError, NotFoundError, ValidationError } from "./errors";
import { getRuntime } from "./runtime";
import { executeAgentCommand, invertCommand, type AgentCommand } from "./agentCommands";
import { retrieveContext } from "../ai/contextRetriever";
import { requestSignature } from "../ai/signature";
import { validatePlan, stagePlan } from "../ai/orchestrator";
import { selectValueEngineerProvider } from "../ai/select";
import type { AgentIntent } from "../ai/types";

const INTENTS: AgentIntent[] = ["draft_case", "suggest_use_cases", "fill_inputs", "draft_hypothesis", "explain"];

export interface AgentSessionRow {
  id: string;
  workspaceId: string;
  businessCaseId: string;
  userId: string;
  provider: string;
  model: string | null;
  status: string;
  retrievalSnapshotRef: string | null;
}
interface ScenarioRow { id: string; kind: string }
interface AgentMessageRow { id: string; sessionId: string; role: string; content: string; planRef: string | null }
export interface ProposedChangeRow {
  id: string;
  workspaceId: string;
  sessionId: string;
  kind: string;
  targetRef: string;
  forwardCommandJson: AgentCommand;
  inverseCommandJson: AgentCommand;
  diffSummaryJson: Record<string, unknown>;
  provenanceJson: unknown[];
  warningsJson: string[];
  status: string;
  decidedBy: string | null;
  decidedAt: Date | null;
}

// ── start / resume a session ─────────────────────────────────────────
const startSchema = z.object({ businessCaseId: z.string().min(1) });
export type StartSessionArgs = z.infer<typeof startSchema>;

/** Resolve the scenario the agent edits (baseline preferred, else the first). */
async function resolveScenario(ctx: AuthContext, businessCaseId: string): Promise<ScenarioRow> {
  const repo = getRuntime().repo;
  const scenarios = await repo.findMany<ScenarioRow>("Scenario", ctx.workspaceId, { businessCaseId }, { orderBy: { id: "asc" } });
  const baseline = scenarios.find((s) => s.kind === "baseline") ?? scenarios[0];
  if (!baseline) throw new NotFoundError("Scenario");
  return baseline;
}

export async function startAgentSession(ctx: AuthContext, args: StartSessionArgs): Promise<AgentSessionRow> {
  if (!can(ctx, "view")) throw new ForbiddenError("view", "BusinessCase");
  const parsed = startSchema.safeParse(args);
  if (!parsed.success) throw new ValidationError("invalid startAgentSession args", parsed.error.flatten());
  const rt = getRuntime();
  await rt.repo.findByIdOrThrow("BusinessCase", ctx.workspaceId, parsed.data.businessCaseId);

  // v1 lock: a single ACTIVE session per case.
  const existing = await rt.repo.findFirst<AgentSessionRow>("AgentSession", ctx.workspaceId, {
    businessCaseId: parsed.data.businessCaseId,
    status: "active",
  });
  if (existing) return existing;

  const provider = selectValueEngineerProvider();
  const row = await rt.repo.create<AgentSessionRow>("AgentSession", ctx.workspaceId, {
    id: rt.idGen.next(),
    businessCaseId: parsed.data.businessCaseId,
    userId: ctx.principal.id,
    provider: provider.name,
    model: process.env.OPENVALUE_AI_MODEL ?? null,
    status: "active",
    retrievalSnapshotRef: null,
  });
  return row;
}

// ── send a message → plan → validate → stage ─────────────────────────
const sendSchema = z.object({
  sessionId: z.string().min(1),
  message: z.string().min(1),
  intent: z.enum(["draft_case", "suggest_use_cases", "fill_inputs", "draft_hypothesis", "explain"]),
});
export type SendMessageArgs = z.infer<typeof sendSchema>;

export interface SendMessageResult {
  assistantMessage: string;
  provider: string;
  proposedChanges: ProposedChangeRow[];
  reads: Record<string, unknown>;
  /** Set when the provider produced an invalid plan (rejected by the gate; nothing staged). */
  invalid?: { reason: string; detail: string };
}

export async function sendAgentMessage(ctx: AuthContext, args: SendMessageArgs): Promise<SendMessageResult> {
  if (!can(ctx, "view")) throw new ForbiddenError("view", "BusinessCase");
  const parsed = sendSchema.safeParse(args);
  if (!parsed.success) throw new ValidationError("invalid sendAgentMessage args", parsed.error.flatten());
  const { sessionId, message, intent } = parsed.data;
  const rt = getRuntime();

  const session = await rt.repo.findByIdOrThrow<AgentSessionRow>("AgentSession", ctx.workspaceId, sessionId);
  const scenario = await resolveScenario(ctx, session.businessCaseId);

  // 1. record the user turn.
  await rt.repo.createChild<AgentMessageRow>("AgentMessage", {
    id: rt.idGen.next(),
    sessionId,
    role: "user",
    content: message,
    planRef: null,
  });

  // 2. retrieve context (service-layer reads, ACL-filtered) and build the deterministic signature.
  const bundle = await retrieveContext(ctx, session.businessCaseId, scenario.id);
  const signature = requestSignature(intent, message, bundle);

  // 3. provider plan.
  const provider = selectValueEngineerProvider();
  const plan = await provider.generatePlan({ intent, businessCaseId: session.businessCaseId, userMessage: message, signature, context: bundle });

  // 4. validation gate (NC3 + allowlist).
  const validated = validatePlan(plan);
  if (!validated.ok) {
    await rt.repo.createChild<AgentMessageRow>("AgentMessage", {
      id: rt.idGen.next(),
      sessionId,
      role: "assistant",
      content: "The assistant produced an invalid response and it was discarded.",
      planRef: null,
    });
    return { assistantMessage: "The assistant produced an invalid response and it was discarded.", provider: provider.name, proposedChanges: [], reads: {}, invalid: { reason: validated.reason, detail: validated.detail } };
  }

  // 5. stage writes (dry-run) + execute reads.
  const { staged, reads } = await stagePlan(ctx, bundle, validated);

  // 6. persist the assistant turn + one ProposedChange row per staged change.
  const assistantMsg = await rt.repo.createChild<AgentMessageRow>("AgentMessage", {
    id: rt.idGen.next(),
    sessionId,
    role: "assistant",
    content: validated.message,
    planRef: signature,
  });
  void assistantMsg;

  const proposedChanges: ProposedChangeRow[] = [];
  for (const change of staged) {
    const row = await rt.repo.create<ProposedChangeRow>("ProposedChange", ctx.workspaceId, {
      id: rt.idGen.next(),
      sessionId,
      kind: change.kind,
      targetRef: change.targetRef,
      forwardCommandJson: change.forwardCommand,
      inverseCommandJson: change.inverseCommand,
      diffSummaryJson: change.diffSummary,
      provenanceJson: change.provenance,
      warningsJson: change.warnings,
      status: "pending",
    });
    proposedChanges.push(row);
  }

  return { assistantMessage: validated.message, provider: provider.name, proposedChanges, reads };
}

// ── approve / reject ─────────────────────────────────────────────────
export async function approveChange(ctx: AuthContext, changeId: string): Promise<ProposedChangeRow> {
  if (!can(ctx, "edit")) throw new ForbiddenError("edit", "BusinessCase");
  const rt = getRuntime();
  const change = await rt.repo.findByIdOrThrow<ProposedChangeRow>("ProposedChange", ctx.workspaceId, changeId);
  if (change.status !== "pending") throw new InvariantError(`ProposedChange ${changeId} is not pending`);

  // Apply the SAME command for real — kernel re-checks can() + audits it.
  const outcome = await executeAgentCommand(ctx, change.forwardCommandJson, { dryRun: false });
  // Authoritative inverse computed from the REAL pre-image (create ops get their concrete id here).
  const inverse = invertCommand(change.forwardCommandJson, outcome);

  return rt.repo.updateById<ProposedChangeRow>("ProposedChange", ctx.workspaceId, changeId, {
    status: "approved",
    inverseCommandJson: inverse,
    diffSummaryJson: { before: outcome.before, after: outcome.after },
    decidedBy: ctx.principal.id,
    decidedAt: rt.clock.date(),
  });
}

export async function rejectChange(ctx: AuthContext, changeId: string): Promise<ProposedChangeRow> {
  if (!can(ctx, "edit")) throw new ForbiddenError("edit", "BusinessCase");
  const rt = getRuntime();
  const change = await rt.repo.findByIdOrThrow<ProposedChangeRow>("ProposedChange", ctx.workspaceId, changeId);
  if (change.status !== "pending") throw new InvariantError(`ProposedChange ${changeId} is not pending`);
  return rt.repo.updateById<ProposedChangeRow>("ProposedChange", ctx.workspaceId, changeId, {
    status: "rejected",
    decidedBy: ctx.principal.id,
    decidedAt: rt.clock.date(),
  });
}

// ── undo (pop the last approved-not-reverted change) ─────────────────
export async function undoLastChange(ctx: AuthContext, sessionId: string): Promise<ProposedChangeRow | null> {
  if (!can(ctx, "edit")) throw new ForbiddenError("edit", "BusinessCase");
  const rt = getRuntime();
  await rt.repo.findByIdOrThrow("AgentSession", ctx.workspaceId, sessionId);
  const approved = await rt.repo.findMany<ProposedChangeRow>("ProposedChange", ctx.workspaceId, { sessionId, status: "approved" });
  const stack = approved
    .filter((c) => (c.diffSummaryJson as { reverted?: boolean }).reverted !== true)
    .sort((a, b) => {
      const at = a.decidedAt ? new Date(a.decidedAt).getTime() : 0;
      const bt = b.decidedAt ? new Date(b.decidedAt).getTime() : 0;
      if (at !== bt) return bt - at;
      return a.id < b.id ? 1 : -1;
    });
  const last = stack[0];
  if (!last) return null;

  await executeAgentCommand(ctx, last.inverseCommandJson, { dryRun: false });
  return rt.repo.updateById<ProposedChangeRow>("ProposedChange", ctx.workspaceId, last.id, {
    diffSummaryJson: { ...last.diffSummaryJson, reverted: true },
  });
}

// ── read: session view ───────────────────────────────────────────────
export interface AgentSessionView {
  session: AgentSessionRow;
  messages: AgentMessageRow[];
  pendingChanges: ProposedChangeRow[];
  undoDepth: number;
}

export async function getAgentSession(ctx: AuthContext, sessionId: string): Promise<AgentSessionView> {
  if (!can(ctx, "view")) throw new ForbiddenError("view", "AgentSession");
  const rt = getRuntime();
  const session = await rt.repo.findByIdOrThrow<AgentSessionRow>("AgentSession", ctx.workspaceId, sessionId);
  const messages = await rt.repo.findManyChild<AgentMessageRow>("AgentMessage", { sessionId }, { orderBy: { createdAt: "asc" } });
  const changes = await rt.repo.findMany<ProposedChangeRow>("ProposedChange", ctx.workspaceId, { sessionId });
  const pendingChanges = changes.filter((c) => c.status === "pending");
  const undoDepth = changes.filter((c) => c.status === "approved" && (c.diffSummaryJson as { reverted?: boolean }).reverted !== true).length;
  return { session, messages, pendingChanges, undoDepth };
}

/** Exposed for callers that want the supported intent list (e.g. UI dropdown). */
export function agentIntents(): AgentIntent[] {
  return [...INTENTS];
}
