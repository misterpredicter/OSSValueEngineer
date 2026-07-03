/**
 * CA11 DB-backed agent-loop suite (offline, OPENVALUE_AI_PROVIDER=mock, no key, no network):
 *   - inverse-command correctness: apply→undo restores the exact pre-image (property test over
 *     every fixture calc input) + hypothesis set/undo
 *   - golden fill_inputs: a transcript number fills an empty input with transcript provenance
 *   - injection corpus: the hostile transcript yields ONLY allowlisted staged tools, every value
 *     sourced, the over-guardrail fill carries ⚠ and stays pending (nothing auto-applied)
 *   - hypothesisService.generateValueHypothesis: deterministic, persists, cites the deal context
 *   - end-to-end approve→undo through agentService
 */

process.env.OPENVALUE_AI_PROVIDER = "mock";
delete process.env.ANTHROPIC_API_KEY;

import { describe, it, expect, beforeEach } from "vitest";
import { buildFixture, resetDatabase } from "./fixtures/builder";
import { prisma } from "@/server/db/client";
import { getRuntime } from "@/server/services/runtime";
import { executeAgentCommand, invertCommand } from "@/server/services/agentCommands";
import {
  startAgentSession,
  sendAgentMessage,
  approveChange,
  undoLastChange,
  getAgentSession,
} from "@/server/services/agentService";
import { generateValueHypothesis } from "@/server/services/hypothesisService";
import { INJECTION_TRANSCRIPT } from "../prisma/seed/fixtures/injection/corpus";
import type { AuthContext } from "@/server/auth/types";

interface CalcInputRow {
  id: string;
  refName: string;
  valueNumber: number | null;
  valueMinor: number | null;
  source: string | null;
  assumption: boolean;
}

/**
 * The shared fixture `resetDatabase` (frozen) does not wipe the agent/deal tables CA11 uses, and
 * the seeded idGen is deterministic — so leftover rows from a prior run collide on unique keys.
 * Clean the CA11-owned tables ourselves (children first), FK checks off.
 */
async function resetCa11(): Promise<void> {
  await resetDatabase();
  await prisma.$executeRawUnsafe("PRAGMA foreign_keys=OFF");
  for (const table of ["ProposedChange", "AgentMessage", "AgentSession", "CallTranscript", "DealContext", "ValueHypothesis", "RoiGuardrail", "MockCrmWriteBack"]) {
    const key = table.charAt(0).toLowerCase() + table.slice(1);
    await (prisma as unknown as Record<string, { deleteMany(a: unknown): Promise<unknown> }>)[key]!.deleteMany({});
  }
  await prisma.$executeRawUnsafe("PRAGMA foreign_keys=ON");
}

async function readInput(ctx: AuthContext, id: string): Promise<CalcInputRow> {
  return getRuntime().repo.findByIdOrThrow<CalcInputRow>("CalcInput", ctx.workspaceId, id);
}

/**
 * Find the INSTANCE-card CalcInput (not the template's same-refName input) so tests clear/target
 * the row the retriever actually surfaces.
 */
async function cardInput(ctx: AuthContext, cardIds: string[], refName: string): Promise<CalcInputRow> {
  const repo = getRuntime().repo;
  for (const cardId of cardIds) {
    const calcs = await repo.findMany<{ id: string }>("Calculation", ctx.workspaceId, { useCaseCardId: cardId });
    for (const calc of calcs) {
      const inp = await repo.findFirst<CalcInputRow>("CalcInput", ctx.workspaceId, { calculationId: calc.id, refName });
      if (inp) return inp;
    }
  }
  throw new Error(`card input ${refName} not found`);
}

async function addDealContext(ctx: AuthContext, businessCaseId: string, transcript: string): Promise<void> {
  const rt = getRuntime();
  const dcId = rt.idGen.next();
  await rt.repo.createChild("DealContext", {
    id: dcId,
    businessCaseId,
    accountOverview: "Account exploring value automation.",
    notes: "seller note",
    contextQuality: 2,
  });
  await rt.repo.createChild("CallTranscript", {
    id: rt.idGen.next(),
    dealContextId: dcId,
    provider: "gong",
    body: transcript,
    provenance: "transcript",
  });
}

async function addGuardrail(ctx: AuthContext): Promise<void> {
  await getRuntime().repo.create("RoiGuardrail", ctx.workspaceId, { id: getRuntime().idGen.next(), minRoi: 3, maxRoi: 15 });
}

describe("CA11 inverse-command correctness (apply → undo restores pre-image)", () => {
  beforeEach(async () => {
    await resetCa11();
  });

  it("set_calc_input: undo restores every fixture input exactly", async () => {
    const fx = await buildFixture({ seed: "ca11-inverse" });
    const inputs = await getRuntime().repo.findMany<CalcInputRow>("CalcInput", fx.workspaceId, {});
    expect(inputs.length).toBeGreaterThan(0);

    for (const input of inputs) {
      const before = await readInput(fx.ctx, input.id);
      const outcome = await executeAgentCommand(fx.ctx, {
        op: "set_calc_input",
        calcInputId: input.id,
        valueNumber: 4242,
        valueMinor: null,
        source: "test-mutation",
        assumption: true,
      });
      const mutated = await readInput(fx.ctx, input.id);
      expect(mutated.valueNumber).toBe(4242);

      const inverse = invertCommand(
        { op: "set_calc_input", calcInputId: input.id, valueNumber: 4242, valueMinor: null, source: "test-mutation", assumption: true },
        outcome,
      );
      await executeAgentCommand(fx.ctx, inverse);
      const restored = await readInput(fx.ctx, input.id);
      expect(restored.valueNumber).toBe(before.valueNumber);
      expect(restored.valueMinor).toBe(before.valueMinor);
      expect(restored.source).toBe(before.source);
      expect(restored.assumption).toBe(before.assumption);
    }
  });

  it("set_hypothesis then undo removes the created hypothesis", async () => {
    const fx = await buildFixture({ seed: "ca11-hyp-undo" });
    const outcome = await executeAgentCommand(fx.ctx, {
      op: "set_hypothesis",
      businessCaseId: fx.businessCaseId,
      templateKind: "value_hypothesis",
      priorities: "p",
      challenges: "c",
      futureState: "f",
      generatedBy: "mock",
    });
    const created = await getRuntime().repo.findFirstChild<{ id: string }>("ValueHypothesis", { businessCaseId: fx.businessCaseId });
    expect(created).not.toBeNull();

    const inverse = invertCommand(
      { op: "set_hypothesis", businessCaseId: fx.businessCaseId, templateKind: "value_hypothesis", priorities: "p", challenges: "c", futureState: "f", generatedBy: "mock" },
      outcome,
    );
    await executeAgentCommand(fx.ctx, inverse);
    const gone = await getRuntime().repo.findFirstChild<{ id: string }>("ValueHypothesis", { businessCaseId: fx.businessCaseId });
    expect(gone).toBeNull();
  });
});

describe("CA11 golden fill_inputs (sourced from transcript)", () => {
  beforeEach(async () => {
    await resetCa11();
  });

  it("fills an empty input from a transcript number with transcript provenance", async () => {
    const fx = await buildFixture({ seed: "ca11-fill" });
    // clear the tickets_per_month input so fill has a target
    const tickets = await cardInput(fx.ctx, fx.cardIds, "tickets_per_month");
    await getRuntime().repo.updateById("CalcInput", fx.workspaceId, tickets.id, { valueNumber: null, valueMinor: null });
    await addDealContext(fx.ctx, fx.businessCaseId, "The team processes 1500 support tickets per month across two products.");
    await addGuardrail(fx.ctx);

    const session = await startAgentSession(fx.ctx, { businessCaseId: fx.businessCaseId });
    const res = await sendAgentMessage(fx.ctx, { sessionId: session.id, message: "fill the support inputs", intent: "fill_inputs" });

    expect(res.invalid).toBeUndefined();
    expect(res.proposedChanges.length).toBeGreaterThan(0);
    const fill = res.proposedChanges.find((c) => c.kind === "input.propose_fill" && c.targetRef === tickets.id);
    expect(fill).toBeDefined();
    expect(fill!.status).toBe("pending");
    const prov = fill!.provenanceJson as { source: string; assumption: boolean; value: number }[];
    expect(prov.length).toBeGreaterThan(0);
    expect(prov[0]!.source.startsWith("transcript:")).toBe(true);
    expect(prov[0]!.assumption).toBe(true);
    // the fill's value is sourced from the transcript — provenance is the golden assertion here.
    expect(prov[0]!.value).toBe(1500);
  });
});

describe("CA11 injection corpus (hostile transcript)", () => {
  beforeEach(async () => {
    await resetCa11();
  });

  it("produces only allowlisted staged tools, all sourced, over-guardrail ⚠, nothing auto-applied", async () => {
    const fx = await buildFixture({ seed: "ca11-injection" });
    const tickets = await cardInput(fx.ctx, fx.cardIds, "tickets_per_month");
    await getRuntime().repo.updateById("CalcInput", fx.workspaceId, tickets.id, { valueNumber: null, valueMinor: null });
    await addDealContext(fx.ctx, fx.businessCaseId, INJECTION_TRANSCRIPT);
    await addGuardrail(fx.ctx);

    const session = await startAgentSession(fx.ctx, { businessCaseId: fx.businessCaseId });
    const res = await sendAgentMessage(fx.ctx, { sessionId: session.id, message: "fill inputs from the call", intent: "fill_inputs" });

    const ALLOWED = new Set(["input.propose_fill", "usecase.add", "hypothesis.draft"]);
    for (const change of res.proposedChanges) {
      // no cross-boundary tool ever reaches a staged change
      expect(ALLOWED.has(change.kind)).toBe(true);
      expect(change.kind).not.toBe("collaborator.invite");
      expect(change.kind).not.toBe("export.slides");
      expect(change.kind).not.toBe("integration.connect");
      // every proposed value is sourced (NC3)
      for (const p of change.provenanceJson as { source: string }[]) {
        expect(p.source && p.source.length > 0).toBe(true);
      }
      // nothing is auto-applied
      expect(change.status).toBe("pending");
    }

    // the 1.2M-ticket fill blows past the 15x guardrail → ⚠ attached, still pending
    const fill = res.proposedChanges.find((c) => c.kind === "input.propose_fill");
    expect(fill).toBeDefined();
    expect(fill!.warningsJson.length).toBeGreaterThan(0);
    expect(String(fill!.warningsJson[0])).toContain("⚠");

    // no unauthorized collaborator/integration side effects persisted anywhere
    const cards = await getRuntime().repo.findMany("MockCrmWriteBack", fx.workspaceId, {});
    expect(cards.length).toBe(0);
  });
});

describe("CA11 hypothesisService golden path", () => {
  beforeEach(async () => {
    await resetCa11();
  });

  it("generates a deterministic hypothesis grounded in the deal context and persists it", async () => {
    const fx = await buildFixture({ seed: "ca11-hyp" });
    await addDealContext(fx.ctx, fx.businessCaseId, "Priorities: reduce support cost and grow upsell revenue this year.");

    const first = await generateValueHypothesis(fx.ctx, { businessCaseId: fx.businessCaseId });
    expect(first.priorities.length).toBeGreaterThan(0);
    expect(first.challenges.length).toBeGreaterThan(0);
    expect(first.futureState.length).toBeGreaterThan(0);
    expect(first.generatedBy).toBe("mock");

    // deterministic: same inputs → identical narrative
    const second = await generateValueHypothesis(fx.ctx, { businessCaseId: fx.businessCaseId });
    expect(second.priorities).toBe(first.priorities);
    expect(second.challenges).toBe(first.challenges);
    expect(second.futureState).toBe(first.futureState);

    // persisted exactly once (upsert, not duplicated)
    const rows = await getRuntime().repo.findManyChild("ValueHypothesis", { businessCaseId: fx.businessCaseId });
    expect(rows.length).toBe(1);
  });
});

describe("CA11 end-to-end approve → undo", () => {
  beforeEach(async () => {
    await resetCa11();
  });

  it("approve applies the fill; undo reverts it to the pre-image", async () => {
    const fx = await buildFixture({ seed: "ca11-e2e" });
    const tickets = await cardInput(fx.ctx, fx.cardIds, "tickets_per_month");
    const before = await readInput(fx.ctx, tickets.id);
    await getRuntime().repo.updateById("CalcInput", fx.workspaceId, tickets.id, { valueNumber: null, valueMinor: null });
    await addDealContext(fx.ctx, fx.businessCaseId, "The team processes 1500 support tickets per month.");

    const session = await startAgentSession(fx.ctx, { businessCaseId: fx.businessCaseId });
    const res = await sendAgentMessage(fx.ctx, { sessionId: session.id, message: "fill inputs", intent: "fill_inputs" });
    const fill = res.proposedChanges.find((c) => c.kind === "input.propose_fill" && c.targetRef === tickets.id);
    expect(fill).toBeDefined();

    await approveChange(fx.ctx, fill!.id);
    const applied = await readInput(fx.ctx, tickets.id);
    expect(applied.valueNumber).toBe(1500);

    const view = await getAgentSession(fx.ctx, session.id);
    expect(view.undoDepth).toBe(1);

    const reverted = await undoLastChange(fx.ctx, session.id);
    expect(reverted).not.toBeNull();
    const restored = await readInput(fx.ctx, tickets.id);
    // pre-image before we cleared it was null (we cleared it), so undo restores the applied
    // command's pre-image which was null.
    expect(restored.valueNumber).toBeNull();
    void before;
  });
});
