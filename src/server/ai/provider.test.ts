import { describe, it, expect } from "vitest";
import { resolveProviderName, selectAiProvider, MockProvider } from "./provider";

describe("AiProvider selector", () => {
  it("defaults to mock when no key and no explicit choice", () => {
    expect(resolveProviderName({})).toBe("mock");
  });

  it("selects anthropic when a key is present and no explicit override", () => {
    expect(resolveProviderName({ ANTHROPIC_API_KEY: "sk-test" })).toBe("anthropic");
  });

  it("honors an explicit provider name over key presence", () => {
    expect(resolveProviderName({ OPENVALUE_AI_PROVIDER: "mock", ANTHROPIC_API_KEY: "sk" })).toBe("mock");
    expect(resolveProviderName({ OPENVALUE_AI_PROVIDER: "LOCAL" })).toBe("local");
  });

  it("falls back to mock for an unknown explicit value with no key", () => {
    expect(resolveProviderName({ OPENVALUE_AI_PROVIDER: "bogus" })).toBe("mock");
  });

  it("selectAiProvider returns the MockProvider stub until CA11 lands", () => {
    const provider = selectAiProvider({});
    expect(provider).toBeInstanceOf(MockProvider);
    expect(provider.name).toBe("mock");
  });

  it("MockProvider generatePlan is inert (no tool calls, no fabricated values)", async () => {
    const plan = await new MockProvider().generatePlan({
      intent: "draft_case",
      signature: "sig",
      userMessage: "hello",
    });
    expect(plan.toolCalls).toEqual([]);
    expect(plan.proposedValues).toEqual([]);
    expect(plan.message).toContain("draft_case");
  });
});
