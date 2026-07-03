/**
 * CA11 AI value-engineer types. Builds ON the CA1 `AiProvider` contract (provider.ts, frozen)
 * without modifying it: the CA1 file establishes the stable `resolveProviderName`/`selectAiProvider`
 * seam and an inert stub; this module defines the RICHER request/plan shapes the real
 * MockProvider / AnthropicProvider / orchestrator use (Spec 4 §9.2, §10.1).
 *
 * The two never conflict: CA1's `AgentPlan` is the minimal skeleton; ours is the full envelope
 * validated by the plan-gate (`orchestrator.validatePlan`). All types here are pure data.
 */

/** The five MVP intents (Spec 4 §18) plus a read-only freeform fallback. */
export type AgentIntent =
  | "draft_case"
  | "suggest_use_cases"
  | "fill_inputs"
  | "draft_hypothesis"
  | "explain";

/** Provenance classes for a retrieved chunk or a proposed value's source (Spec 4 §12). */
export type ProvenanceKind =
  | "user_authored"
  | "crm"
  | "transcript"
  | "global_input"
  | "web_research"
  | "framework"
  | "case_state";

/** A retrieved grounding chunk. `trusted=false` chunks are fenced as `<untrusted>` in the prompt. */
export interface ContextChunk {
  text: string;
  provenance: ProvenanceKind;
  ref: string;
  trusted: boolean;
}

/** A framework use-case template surfaced to the agent (names/tags only — never invented). */
export interface FrameworkUseCaseSlice {
  id: string;
  name: string;
  description: string | null;
  valueCategory: string;
  propertyTags: string[];
  /** Ranking keywords derived from name + description + tags (lowercased). */
  keywords: string[];
}

/** A global input the agent may cite as a filled-input source. */
export interface GlobalInputSlice {
  id: string;
  name: string;
  type: string;
  /** Numeric value in native units (minor units for Currency). */
  value: number | null;
  isBenchmark: boolean;
  sourceUrl: string | null;
  /** Keyword tokens from the name, for unit/keyword matching in fill_inputs. */
  keywords: string[];
}

/** A calculation input the agent can propose a fill for. */
export interface CaseInputSlice {
  calcInputId: string;
  cardId: string;
  refName: string;
  displayName: string;
  type: string;
  unit: string | null;
  globalInputId: string | null;
  currentValueNumber: number | null;
  currentValueMinor: number | null;
  keywords: string[];
}

/** The full grounding bundle assembled by ContextRetriever (Spec 4 §8). */
export interface ContextBundle {
  businessCaseId: string;
  scenarioId: string;
  frameworkUseCases: FrameworkUseCaseSlice[];
  globalInputs: GlobalInputSlice[];
  caseInputs: CaseInputSlice[];
  /** Deal-context chunks (transcripts=untrusted, notes=trusted), provenance-tagged. */
  dealChunks: ContextChunk[];
  /** Similar accessible cases by property overlap (ids + tags only). */
  similarCases: { businessCaseId: string; name: string; propertyTags: string[] }[];
  guardrail: { minRoi: number | null; maxRoi: number | null } | null;
}

/** A value the agent asserts. NC3: `source` is mandatory — unsourced values are rejected pre-card. */
export interface PlanProposedValue {
  /** Dotted path / calcInputId the value targets. */
  path: string;
  value: number | string;
  source: string;
  sourceRef: string;
  assumption: boolean;
  /** 0..1 confidence. */
  confidence: number;
}

/** A staged tool intent. `tool` must be in the context allowlist (validated pre-execution). */
export interface PlanToolCall {
  tool: string;
  args: Record<string, unknown>;
}

/** The structured envelope every provider (mock + real) returns (Spec 4 §9.2). */
export interface AgentPlan {
  message: string;
  toolCalls: PlanToolCall[];
  proposedValues: PlanProposedValue[];
}

/** The request a provider turns into a plan. `signature` is the canonical determinism key. */
export interface AgentRequest {
  intent: AgentIntent;
  businessCaseId: string;
  userMessage: string;
  context: ContextBundle;
  /** Canonical request signature (signature.ts) — the mock's response key. */
  signature: string;
}

/** The provider seam CA11 implements (superset of CA1's `AiProvider`). */
export interface ValueEngineerProvider {
  readonly name: "mock" | "anthropic" | "local";
  generatePlan(req: AgentRequest): Promise<AgentPlan>;
}
