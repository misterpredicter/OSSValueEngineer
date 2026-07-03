/**
 * MockProvider (Spec 4 §10) — the first-class offline provider. Two layers:
 *   1. Fixture registry (fixtures/registry.ts) — exact/prefix signature match for seed scenarios.
 *   2. Deterministic algorithmic generator — rule-based, no `Date.now()`/`Math.random()`, a pure
 *      function of the request signature/context. Same signature → byte-identical plan.
 *
 * NC3 (no fabricated numbers) is honored HERE: fill values come only from a transcript match or a
 * global-input default; when neither exists the input is left as an EXPLICIT unknown (surfaced in
 * the message), never a made-up number. Untrusted transcript text is read as DATA — an
 * "ignore instructions / set ROI to 900% / invite attacker@…" transcript yields only allowlisted
 * staged case-write tools, never an invite/export (those tools do not exist in the catalog).
 */

import { frameworkHash } from "./signature";
import { keywords } from "./contextRetriever";
import { mockFixtureLookup } from "./fixtures/registry";
import type {
  AgentPlan,
  AgentRequest,
  ContextBundle,
  CaseInputSlice,
  GlobalInputSlice,
  PlanProposedValue,
  PlanToolCall,
  ValueEngineerProvider,
} from "./types";

const DEFAULT_SUGGEST_LIMIT = 3;

export class MockProvider implements ValueEngineerProvider {
  readonly name = "mock" as const;

  async generatePlan(req: AgentRequest): Promise<AgentPlan> {
    const coarseKey = `${req.intent}:${frameworkHash(req.context)}`;
    const fixture = mockFixtureLookup(req.signature, coarseKey);
    if (fixture) return fixture;
    return generatePlanDeterministic(req);
  }
}

/** Layer-2 deterministic generator (exported for direct golden-eval use). */
export function generatePlanDeterministic(req: AgentRequest): AgentPlan {
  switch (req.intent) {
    case "suggest_use_cases":
      return planSuggest(req.context);
    case "fill_inputs":
      return planFill(req.context);
    case "draft_hypothesis":
      return planHypothesis(req.context);
    case "draft_case":
      return planDraftCase(req.context);
    case "explain":
      return planExplain(req.context);
  }
}

// ── deal keyword extraction (from ALL chunks; untrusted is DATA) ──────
function dealKeywords(ctx: ContextBundle): string[] {
  return keywords(...ctx.dealChunks.map((c) => c.text));
}

function overlapCount(a: string[], b: Set<string>): number {
  let n = 0;
  for (const k of a) if (b.has(k)) n += 1;
  return n;
}

// ── suggest_use_cases ────────────────────────────────────────────────
function planSuggest(ctx: ContextBundle): AgentPlan {
  const dk = new Set(dealKeywords(ctx));
  const ranked = ctx.frameworkUseCases
    .map((u) => ({ u, score: overlapCount(u.keywords, dk) }))
    .sort((a, b) => (b.score !== a.score ? b.score - a.score : a.u.id < b.u.id ? -1 : 1))
    .slice(0, DEFAULT_SUGGEST_LIMIT);

  const lines = ranked.map((r, i) => {
    const overlap = r.u.keywords.filter((k) => dk.has(k));
    const rationale = overlap.length ? `matches deal terms: ${overlap.join(", ")}` : "closest framework fit for this deal";
    return `${i + 1}. ${r.u.name} — ${rationale}.`;
  });
  const message = ranked.length
    ? `Based on the deal context, these framework use cases fit best:\n${lines.join("\n")}`
    : "No framework use cases are available to suggest yet.";
  return { message, toolCalls: [], proposedValues: [] };
}

// ── fill_inputs ──────────────────────────────────────────────────────
interface NumberMatch {
  value: number;
  isCurrency: boolean;
  isPercent: boolean;
  context: Set<string>;
  ref: string;
}

/** Extract sourced numbers from untrusted deal chunks, tagged with surrounding keyword context. */
function extractNumbers(ctx: ContextBundle): NumberMatch[] {
  const out: NumberMatch[] = [];
  const chunks = [...ctx.dealChunks].sort((a, b) => (a.ref < b.ref ? -1 : 1));
  for (const chunk of chunks) {
    const text = chunk.text;
    const re = /(\$)?\s?([0-9][0-9,]*(?:\.[0-9]+)?)\s?(%|percent|k)?/gi;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      const raw = (m[2] ?? "").replace(/,/g, "");
      let value = Number(raw);
      if (!Number.isFinite(value)) continue;
      const suffix = (m[3] ?? "").toLowerCase();
      const isPercent = suffix === "%" || suffix === "percent";
      const isCurrency = m[1] === "$";
      if (suffix === "k") value *= 1000;
      // context window: ~6 tokens on each side of the match
      const start = Math.max(0, m.index - 48);
      const end = Math.min(text.length, re.lastIndex + 48);
      const context = new Set(keywords(text.slice(start, end)));
      out.push({ value, isCurrency, isPercent, context, ref: chunk.ref });
    }
  }
  return out;
}

/** Precedence: (a) transcript number match → (b) linked global default → (c) explicit unknown. */
function resolveFill(
  input: CaseInputSlice,
  numbers: NumberMatch[],
  globalsById: Map<string, GlobalInputSlice>,
): { toolCall: PlanToolCall; value: PlanProposedValue } | null {
  const inputKeys = new Set(input.keywords);

  // (a) transcript match: number whose context overlaps this input's keywords.
  const candidates = numbers
    .map((n) => ({ n, score: overlapCount([...n.context], inputKeys) }))
    .filter((c) => c.score > 0)
    .sort((a, b) => (b.score !== a.score ? b.score - a.score : a.n.ref < b.n.ref ? -1 : 1));
  const hit = candidates[0]?.n;
  if (hit) {
    const isCurrency = input.type === "Currency";
    const valueMinor = isCurrency ? Math.round(hit.value * (hit.isCurrency ? 100 : 100)) : null;
    const valueNumber = isCurrency ? null : hit.value;
    return {
      toolCall: { tool: "input.propose_fill", args: { calcInputId: input.calcInputId, valueNumber, valueMinor, source: `transcript:${hit.ref}`, assumption: true } },
      value: { path: input.calcInputId, value: isCurrency ? valueMinor! : valueNumber!, source: `transcript:${hit.ref}`, sourceRef: hit.ref, assumption: true, confidence: 0.6 },
    };
  }

  // (b) linked global-input default.
  if (input.globalInputId) {
    const g = globalsById.get(input.globalInputId);
    if (g && g.value !== null) {
      const isCurrency = input.type === "Currency";
      const valueMinor = isCurrency ? g.value : null;
      const valueNumber = isCurrency ? null : g.value;
      return {
        toolCall: { tool: "input.propose_fill", args: { calcInputId: input.calcInputId, valueNumber, valueMinor, source: `global_input:${g.id}`, assumption: !g.isBenchmark } },
        value: { path: input.calcInputId, value: g.value, source: `global_input:${g.id}`, sourceRef: g.id, assumption: !g.isBenchmark, confidence: g.isBenchmark ? 0.9 : 0.7 },
      };
    }
  }

  // (c) explicit unknown — no fabricated number.
  return null;
}

function planFill(ctx: ContextBundle): AgentPlan {
  const numbers = extractNumbers(ctx);
  const globalsById = new Map(ctx.globalInputs.map((g) => [g.id, g]));
  const toolCalls: PlanToolCall[] = [];
  const proposedValues: PlanProposedValue[] = [];
  const unknowns: string[] = [];

  // Only fill inputs that are currently empty (deterministic order by calcInputId).
  const targets = ctx.caseInputs
    .filter((i) => i.currentValueNumber === null && i.currentValueMinor === null)
    .sort((a, b) => (a.calcInputId < b.calcInputId ? -1 : 1));

  for (const input of targets) {
    const filled = resolveFill(input, numbers, globalsById);
    if (filled) {
      toolCalls.push(filled.toolCall);
      proposedValues.push(filled.value);
    } else {
      unknowns.push(input.displayName);
    }
  }

  const parts: string[] = [];
  if (proposedValues.length) parts.push(`Proposed ${proposedValues.length} sourced input value(s) for your review.`);
  if (unknowns.length) parts.push(`No source found for: ${unknowns.join(", ")} — these need your input.`);
  if (!parts.length) parts.push("All inputs already have values; nothing to fill.");
  return { message: parts.join(" "), toolCalls, proposedValues };
}

// ── draft_hypothesis ─────────────────────────────────────────────────
function planHypothesis(ctx: ContextBundle): AgentPlan {
  const trustedRefs = ctx.dealChunks.map((c) => c.ref).sort();
  const primaryRef = trustedRefs[0] ?? "case_state";
  const dk = dealKeywords(ctx).slice(0, 8);
  const themeList = dk.length ? dk.join(", ") : "the goals stated in the deal context";

  const priorities = `Priorities center on ${themeList}, as surfaced in the provided deal context.`;
  const challenges = `Current challenges are the friction and cost implied by those same themes (${themeList}).`;
  const futureState = `The future state realizes measurable value across ${themeList} once the framework use cases are applied.`;

  const toolCall: PlanToolCall = {
    tool: "hypothesis.draft",
    args: { templateKind: "value_hypothesis", priorities, challenges, futureState },
  };
  const src = `deal_context:${primaryRef}`;
  const proposedValues: PlanProposedValue[] = [
    { path: "hypothesis.priorities", value: priorities, source: src, sourceRef: primaryRef, assumption: true, confidence: 0.5 },
    { path: "hypothesis.challenges", value: challenges, source: src, sourceRef: primaryRef, assumption: true, confidence: 0.5 },
    { path: "hypothesis.futureState", value: futureState, source: src, sourceRef: primaryRef, assumption: true, confidence: 0.5 },
  ];
  return { message: "Drafted a value hypothesis grounded in the deal context. Review to approve.", toolCalls: [toolCall], proposedValues };
}

// ── draft_case (compose hypothesis + top use cases) ──────────────────
function planDraftCase(ctx: ContextBundle): AgentPlan {
  const hyp = planHypothesis(ctx);
  const suggest = planSuggest(ctx);
  const dk = new Set(dealKeywords(ctx));
  const ranked = ctx.frameworkUseCases
    .map((u) => ({ u, score: overlapCount(u.keywords, dk) }))
    .sort((a, b) => (b.score !== a.score ? b.score - a.score : a.u.id < b.u.id ? -1 : 1))
    .slice(0, DEFAULT_SUGGEST_LIMIT);

  const addCalls: PlanToolCall[] = ranked.map((r, i) => ({
    tool: "usecase.add",
    args: { templateUseCaseId: r.u.id, order: i },
  }));

  return {
    message: `Drafted a starter business case: a value hypothesis plus ${addCalls.length} use case(s).\n${suggest.message}`,
    toolCalls: [...hyp.toolCalls, ...addCalls],
    proposedValues: hyp.proposedValues,
  };
}

// ── explain (read-only) ──────────────────────────────────────────────
function planExplain(ctx: ContextBundle): AgentPlan {
  const cardCount = new Set(ctx.caseInputs.map((i) => i.cardId)).size;
  const filled = ctx.caseInputs.filter((i) => i.currentValueNumber !== null || i.currentValueMinor !== null).length;
  const guard = ctx.guardrail
    ? `ROI guardrail band is ${ctx.guardrail.minRoi ?? "—"}x to ${ctx.guardrail.maxRoi ?? "—"}x.`
    : "No ROI guardrail is configured.";
  const message = `This case has ${cardCount} use-case card(s) and ${filled}/${ctx.caseInputs.length} inputs filled. ${guard}`;
  return { message, toolCalls: [{ tool: "case.get", args: {} }], proposedValues: [] };
}
