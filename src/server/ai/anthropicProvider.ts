/**
 * AnthropicProvider (Spec 4 §4.3, §10.4). Plain `fetch` to the Anthropic Messages API — no SDK
 * dependency, so the offline mock path stays dependency-free. This provider is NEVER exercised by
 * the test suite or the demo: CI runs `OPENVALUE_AI_PROVIDER=mock` with no key and no network.
 * It emits the identical `AgentPlan` envelope the mock does, so the orchestrator's validation gate
 * and approval loop treat both providers the same.
 *
 * Model resolution: `OPENVALUE_AI_MODEL` env, defaulting to `claude-sonnet-5`. We deliberately send
 * a minimal request (model, max_tokens, system, messages, tools) — no `thinking`/`temperature`,
 * which are rejected on current models — and parse a single JSON envelope from the response text.
 */

import { buildSystemPrompt, buildUserPrompt } from "./prompts";
import { toolSchemasForPrompt } from "./tools";
import type { AgentPlan, AgentRequest, ValueEngineerProvider } from "./types";

const ANTHROPIC_URL = "https://api.anthropic.com/v1/messages";
const ANTHROPIC_VERSION = "2023-06-01";
const DEFAULT_MODEL = "claude-sonnet-5";
const DEFAULT_MAX_TOKENS = 4096;

export interface AnthropicProviderOptions {
  apiKey: string;
  model?: string;
  maxTokens?: number;
  /** Injectable fetch for tests; defaults to global fetch. */
  fetchImpl?: typeof fetch;
}

interface AnthropicContentBlock {
  type: string;
  text?: string;
}
interface AnthropicResponse {
  content?: AnthropicContentBlock[];
}

export class AnthropicProvider implements ValueEngineerProvider {
  readonly name = "anthropic" as const;
  private readonly apiKey: string;
  private readonly model: string;
  private readonly maxTokens: number;
  private readonly fetchImpl: typeof fetch;

  constructor(opts: AnthropicProviderOptions) {
    if (!opts.apiKey) throw new Error("AnthropicProvider requires an apiKey");
    this.apiKey = opts.apiKey;
    this.model = opts.model ?? process.env.OPENVALUE_AI_MODEL ?? DEFAULT_MODEL;
    const envMax = Number(process.env.OPENVALUE_AI_MAX_TOKENS);
    this.maxTokens = opts.maxTokens ?? (Number.isFinite(envMax) && envMax > 0 ? envMax : DEFAULT_MAX_TOKENS);
    this.fetchImpl = opts.fetchImpl ?? fetch;
  }

  async generatePlan(req: AgentRequest): Promise<AgentPlan> {
    const system = buildSystemPrompt(req.context);
    const user = buildUserPrompt(req.intent, req.userMessage);

    const body = {
      model: this.model,
      max_tokens: this.maxTokens,
      system,
      messages: [{ role: "user", content: user }],
      tools: toolSchemasForPrompt().map((t) => ({
        name: t.name,
        description: t.description,
        input_schema: { type: "object", additionalProperties: true },
      })),
    };

    const res = await this.fetchImpl(ANTHROPIC_URL, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": this.apiKey,
        "anthropic-version": ANTHROPIC_VERSION,
      },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      throw new Error(`AnthropicProvider: ${res.status} ${res.statusText} ${detail.slice(0, 200)}`);
    }

    const json = (await res.json()) as AnthropicResponse;
    const text = (json.content ?? [])
      .filter((b) => b.type === "text" && typeof b.text === "string")
      .map((b) => b.text as string)
      .join("");
    return parsePlanEnvelope(text);
  }
}

/** Extract the first JSON object from the model's text and coerce it into an AgentPlan. */
export function parsePlanEnvelope(text: string): AgentPlan {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end === -1 || end < start) {
    throw new Error("AnthropicProvider: response contained no JSON plan envelope");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text.slice(start, end + 1));
  } catch {
    throw new Error("AnthropicProvider: plan envelope was not valid JSON");
  }
  const obj = parsed as Record<string, unknown>;
  return {
    message: typeof obj.message === "string" ? obj.message : "",
    toolCalls: Array.isArray(obj.toolCalls) ? (obj.toolCalls as AgentPlan["toolCalls"]) : [],
    proposedValues: Array.isArray(obj.proposedValues) ? (obj.proposedValues as AgentPlan["proposedValues"]) : [],
  };
}
