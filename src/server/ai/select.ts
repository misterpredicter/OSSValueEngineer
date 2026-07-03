/**
 * Provider selection for the VE agent (CA11). Reuses CA1's `resolveProviderName` env rule
 * (provider.ts, frozen) but constructs the RICHER providers: MockProvider (default, offline),
 * AnthropicProvider (when keyed), and a LocalProvider seam (falls back to mock until wired).
 * CI/demo run `OPENVALUE_AI_PROVIDER=mock` → always the offline MockProvider, no key, no network.
 */

import { resolveProviderName, type SelectProviderEnv } from "./provider";
import { MockProvider } from "./mockProvider";
import { AnthropicProvider } from "./anthropicProvider";
import type { ValueEngineerProvider } from "./types";

export function selectValueEngineerProvider(env: SelectProviderEnv = process.env): ValueEngineerProvider {
  const name = resolveProviderName(env);
  if (name === "anthropic" && env.ANTHROPIC_API_KEY) {
    return new AnthropicProvider({ apiKey: env.ANTHROPIC_API_KEY, model: env.OPENVALUE_AI_MODEL });
  }
  // "local" seam: no self-hosted adapter wired yet → deterministic mock (offline-safe).
  return new MockProvider();
}
