/**
 * AiProvider interface + selector skeleton (CA1).
 *
 * CA11 replaces the internals (real MockProvider fixture registry + AnthropicProvider +
 * LocalProvider seam). This file establishes ONLY the stable interface and the selection
 * rule so other workstreams can code against it:
 *   - `OPENVALUE_AI_PROVIDER` selects the provider explicitly.
 *   - Default is `mock` whenever no `ANTHROPIC_API_KEY` is present (offline-first).
 *
 * Determinism: providers must not read `Date.now()`/`Math.random()`; the orchestrator
 * injects clock/idGen. The MockProvider stub below is deterministic by construction.
 */

export interface ProposedValue {
  refName: string;
  value: number;
  /** Provenance is mandatory downstream; an unsourced value is rejected before any card renders. */
  source: string | null;
  assumption?: boolean;
}

export interface ToolCall {
  tool: string;
  args: Record<string, unknown>;
}

export interface AgentPlan {
  message: string;
  toolCalls: ToolCall[];
  proposedValues: ProposedValue[];
}

export interface GeneratePlanRequest {
  intent: string;
  /** Canonicalized context signature (framework/deal/globals/case hashes + normalized message). */
  signature: string;
  userMessage: string;
}

export interface AiProvider {
  readonly name: string;
  generatePlan(req: GeneratePlanRequest): Promise<AgentPlan>;
}

/**
 * Trivial deterministic stub. CA11 replaces the body with the real mock (fixture registry
 * + algorithmic fallback). It intentionally proposes NO values and NO tool calls so that,
 * until CA11 lands, the agent surface is inert rather than fabricating output.
 */
export class MockProvider implements AiProvider {
  readonly name = "mock";
  async generatePlan(req: GeneratePlanRequest): Promise<AgentPlan> {
    return {
      message: `MOCK MODE — no AI provider configured. Intent "${req.intent}" acknowledged.`,
      toolCalls: [],
      proposedValues: [],
    };
  }
}

export type AiProviderName = "mock" | "anthropic" | "local";

export interface SelectProviderEnv {
  OPENVALUE_AI_PROVIDER?: string;
  ANTHROPIC_API_KEY?: string;
  [key: string]: string | undefined;
}

/** Resolve which provider name should be active given the environment. */
export function resolveProviderName(env: SelectProviderEnv = process.env): AiProviderName {
  const explicit = env.OPENVALUE_AI_PROVIDER?.trim().toLowerCase();
  if (explicit === "mock" || explicit === "anthropic" || explicit === "local") {
    return explicit;
  }
  // No explicit choice: use anthropic only when a key exists, else mock (offline default).
  return env.ANTHROPIC_API_KEY ? "anthropic" : "mock";
}

/**
 * Return an AiProvider. Until CA11 lands, every resolved name maps to the MockProvider stub
 * (the interface is stable; only the internals change). This keeps the app runnable offline.
 */
export function selectAiProvider(env: SelectProviderEnv = process.env): AiProvider {
  // CA11 will branch on resolveProviderName(env) to construct Anthropic/Local providers.
  resolveProviderName(env);
  return new MockProvider();
}
