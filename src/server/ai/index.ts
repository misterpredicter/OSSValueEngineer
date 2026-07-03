/**
 * CA11 AI value-engineer barrel. The four transports (UI, REST, MCP, agent) reach the agent
 * through agentService; this exposes the provider/retriever/orchestrator internals for tests and
 * for agentService. CA1's provider.ts (interface + selector rule) is re-exported unchanged.
 */

export * from "./types";
export * from "./signature";
export * from "./tools";
export * from "./contextRetriever";
export * from "./mockProvider";
export * from "./anthropicProvider";
export * from "./prompts";
export * from "./orchestrator";
export * from "./select";
export {
  resolveProviderName,
  selectAiProvider,
  MockProvider as StubMockProvider,
  type AiProvider,
  type SelectProviderEnv,
} from "./provider";
