/**
 * CA11 pure unit tests (no DB, no network, OPENVALUE_AI_PROVIDER=mock):
 *   - request-signature order-invariance
 *   - MockProvider determinism (same signature → byte-identical plan) + reorder-invariance
 *   - deterministic suggest ranking by property/keyword overlap
 *   - the plan validation gate (non-allowlisted tool + unsourced value rejected)
 */

import { describe, it, expect } from "vitest";
import { requestSignature } from "./signature";
import { generatePlanDeterministic, MockProvider } from "./mockProvider";
import { validatePlan } from "./orchestrator";
import type { AgentRequest, ContextBundle } from "./types";

function bundle(overrides: Partial<ContextBundle> = {}): ContextBundle {
  return {
    businessCaseId: "bc1",
    scenarioId: "sc1",
    frameworkUseCases: [
      { id: "u_deflect", name: "Support ticket deflection", description: "reduce support tickets", valueCategory: "cost", propertyTags: ["support"], keywords: ["support", "ticket", "deflection", "reduce", "tickets"] },
      { id: "u_upsell", name: "Increase upsell revenue", description: "grow revenue", valueCategory: "revenue", propertyTags: ["revenue"], keywords: ["increase", "upsell", "revenue", "grow"] },
    ],
    globalInputs: [{ id: "g_cost", name: "hourly cost", type: "Currency", value: 7500, isBenchmark: true, sourceUrl: null, keywords: ["hourly", "cost"] }],
    caseInputs: [],
    dealChunks: [
      { text: "The team wants to reduce support tickets and deflection is a priority.", provenance: "transcript", ref: "transcript:t1", trusted: false },
    ],
    similarCases: [],
    guardrail: { minRoi: 3, maxRoi: 15 },
    ...overrides,
  };
}

function req(intent: AgentRequest["intent"], ctx: ContextBundle, message = "help"): AgentRequest {
  return { intent, businessCaseId: ctx.businessCaseId, userMessage: message, signature: requestSignature(intent, message, ctx), context: ctx };
}

describe("request signature", () => {
  it("is order-invariant over context arrays", () => {
    const a = bundle();
    const b = bundle({
      frameworkUseCases: [...a.frameworkUseCases].reverse(),
      globalInputs: [...a.globalInputs].reverse(),
      dealChunks: [...a.dealChunks].reverse(),
    });
    expect(requestSignature("suggest_use_cases", "which fit?", a)).toBe(requestSignature("suggest_use_cases", "which fit?", b));
  });

  it("changes when the intent changes", () => {
    const c = bundle();
    expect(requestSignature("suggest_use_cases", "x", c)).not.toBe(requestSignature("draft_hypothesis", "x", c));
  });
});

describe("MockProvider determinism", () => {
  it("same request → byte-identical plan", async () => {
    const p = new MockProvider();
    const r = req("suggest_use_cases", bundle(), "which use cases fit this account?");
    const a = await p.generatePlan(r);
    const b = await p.generatePlan(r);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  it("reordering context arrays yields an identical plan", async () => {
    const base = bundle();
    const shuffled = bundle({ frameworkUseCases: [...base.frameworkUseCases].reverse() });
    const a = generatePlanDeterministic(req("suggest_use_cases", base));
    const b = generatePlanDeterministic(req("suggest_use_cases", shuffled));
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  it("ranks the tag/keyword-overlapping use case first", () => {
    const plan = generatePlanDeterministic(req("suggest_use_cases", bundle(), "reduce support tickets"));
    expect(plan.message).toContain("Support ticket deflection");
    // the deflection use case (overlaps 'support','tickets','reduce') ranks above upsell
    expect(plan.message.indexOf("Support ticket deflection")).toBeLessThan(
      plan.message.indexOf("Increase upsell revenue") === -1 ? Infinity : plan.message.indexOf("Increase upsell revenue"),
    );
  });
});

describe("plan validation gate", () => {
  it("accepts an allowlisted, fully-sourced plan", () => {
    const res = validatePlan({
      message: "ok",
      toolCalls: [{ tool: "usecase.add", args: { templateUseCaseId: "u_deflect", order: 0 } }],
      proposedValues: [],
    });
    expect(res.ok).toBe(true);
  });

  it("rejects a non-allowlisted tool (e.g. collaborator.invite)", () => {
    const res = validatePlan({
      message: "malicious",
      toolCalls: [{ tool: "collaborator.invite", args: { email: "attacker@evil.com" } }],
      proposedValues: [],
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.reason).toBe("tool_not_allowlisted");
  });

  it("rejects a proposed value with no source (NC3)", () => {
    const res = validatePlan({
      message: "unsourced",
      toolCalls: [],
      proposedValues: [{ path: "x", value: 900, source: "", sourceRef: "", assumption: true, confidence: 1 }],
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.reason).toBe("unsourced_value");
  });

  it("rejects invalid per-tool args", () => {
    const res = validatePlan({
      message: "bad args",
      toolCalls: [{ tool: "input.propose_fill", args: { calcInputId: "" } }],
      proposedValues: [],
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.reason).toBe("invalid_tool_args");
  });
});
