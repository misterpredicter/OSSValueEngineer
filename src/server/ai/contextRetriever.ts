/**
 * ContextRetriever (Spec 4 §8). Assembles the grounding bundle for one agent turn from STRUCTURED
 * reads through the service layer with the caller's AuthContext — no vector DB, no embeddings.
 * Because every read is tenant-scoped (TenantRepo) and gated by `can(view)`, the retriever can
 * only ever surface chunks from the caller's workspace and objects the user can read: the
 * sneakiest cross-tenant leak path is closed by construction (R3, §8 tenant/ACL safety).
 *
 * Untrusted deal content (CRM overview, transcripts) is tagged `trusted:false` so the prompt
 * builder fences it in `<untrusted>` markers and never treats it as instructions (§9.1).
 */

import { can, type AuthContext } from "../auth/types";
import { ForbiddenError } from "../services/errors";
import { getRuntime } from "../services/runtime";
import type {
  ContextBundle,
  ContextChunk,
  FrameworkUseCaseSlice,
  GlobalInputSlice,
  CaseInputSlice,
} from "./types";

const STOP = new Set(["the", "a", "an", "of", "to", "and", "per", "for", "in", "on", "by", "with", "cost", "value"]);

/** Lowercase alnum tokens, stopword-filtered, deduped, sorted (deterministic). */
export function keywords(...texts: (string | null | undefined)[]): string[] {
  const toks = texts
    .filter((t): t is string => !!t)
    .join(" ")
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, " ")
    .split(/\s+/)
    .filter((t) => t.length > 2 && !STOP.has(t));
  return Array.from(new Set(toks)).sort();
}

interface FrameworkRow { id: string; version: number }
interface UseCaseRow { id: string; name: string; description: string | null; valueCategory: string }
interface GlobalRow { id: string; name: string; type: string; valueNumber: number | null; valueMinor: number | null; isBenchmark: boolean; sourceUrl: string | null }
interface CardRow { id: string; scenarioId: string; templateUseCaseId: string }
interface CalcRow { id: string; useCaseCardId: string | null }
interface InputRow { id: string; calculationId: string; refName: string; displayName: string; type: string; unit: string | null; globalInputId: string | null; valueNumber: number | null; valueMinor: number | null }
interface DealContextRow { id: string; accountOverview: string | null; notes: string | null }
interface TranscriptRow { id: string; provider: string; body: string; provenance: string }
interface GuardrailRow { minRoi: number | null; maxRoi: number | null }
interface BusinessCaseRow { id: string; name: string }
interface PropRow { useCaseId: string; propertyValueId: string }
interface PropValueRow { id: string; label: string }

/** Resolve property-tag labels for a set of use-case template ids (child reads, no workspace col). */
async function propertyTags(useCaseIds: string[]): Promise<Map<string, string[]>> {
  const repo = getRuntime().repo;
  const out = new Map<string, string[]>();
  if (useCaseIds.length === 0) return out;
  const links = await repo.findManyChild<PropRow>("UseCaseProperty", { useCaseId: { in: useCaseIds } });
  const valueIds = Array.from(new Set(links.map((l) => l.propertyValueId)));
  const values = valueIds.length
    ? await repo.findManyChild<PropValueRow>("PropertyValue", { id: { in: valueIds } })
    : [];
  const labelById = new Map(values.map((v) => [v.id, v.label]));
  for (const l of links) {
    const label = labelById.get(l.propertyValueId);
    if (!label) continue;
    const arr = out.get(l.useCaseId) ?? [];
    arr.push(label);
    out.set(l.useCaseId, arr);
  }
  return out;
}

/**
 * Retrieve the grounding bundle for `(businessCaseId, scenarioId)`. Enforces `can(view)` and
 * runs every read through the tenant-scoped repo with `ctx.workspaceId`.
 */
export async function retrieveContext(
  ctx: AuthContext,
  businessCaseId: string,
  scenarioId: string,
): Promise<ContextBundle> {
  if (!can(ctx, "view")) throw new ForbiddenError("view", "BusinessCase");
  const repo = getRuntime().repo;
  const ws = ctx.workspaceId;

  // 1. Framework use-case library slice.
  const fw = await repo.findFirst<FrameworkRow>("ValueFramework", ws);
  const templates = fw
    ? await repo.findManyChild<UseCaseRow>("UseCaseTemplate", { frameworkId: fw.id }, { orderBy: { name: "asc" } })
    : [];
  const tagMap = await propertyTags(templates.map((t) => t.id));
  const frameworkUseCases: FrameworkUseCaseSlice[] = templates.map((t) => {
    const tags = (tagMap.get(t.id) ?? []).sort();
    return {
      id: t.id,
      name: t.name,
      description: t.description,
      valueCategory: t.valueCategory,
      propertyTags: tags,
      keywords: keywords(t.name, t.description, tags.join(" "), t.valueCategory),
    };
  });

  // 2. Global inputs / benchmarks.
  const globals = await repo.findMany<GlobalRow>("GlobalInput", ws, {}, { orderBy: { name: "asc" } });
  const globalInputs: GlobalInputSlice[] = globals.map((g) => ({
    id: g.id,
    name: g.name,
    type: g.type,
    value: g.type === "Currency" ? g.valueMinor : g.valueNumber,
    isBenchmark: g.isBenchmark,
    sourceUrl: g.sourceUrl,
    keywords: keywords(g.name),
  }));

  // 3. Current case inputs (leaf inputs of this scenario's cards' calcs).
  const cards = await repo.findMany<CardRow>("UseCaseCard", ws, { scenarioId }, { orderBy: { order: "asc" } });
  const caseInputs: CaseInputSlice[] = [];
  for (const card of cards) {
    const calcs = await repo.findMany<CalcRow>("Calculation", ws, { useCaseCardId: card.id });
    for (const calc of calcs) {
      const inputs = await repo.findMany<InputRow>("CalcInput", ws, { calculationId: calc.id }, { orderBy: { refName: "asc" } });
      for (const inp of inputs) {
        caseInputs.push({
          calcInputId: inp.id,
          cardId: card.id,
          refName: inp.refName,
          displayName: inp.displayName,
          type: inp.type,
          unit: inp.unit,
          globalInputId: inp.globalInputId,
          currentValueNumber: inp.valueNumber,
          currentValueMinor: inp.valueMinor,
          keywords: keywords(inp.displayName, inp.refName, inp.unit ?? undefined),
        });
      }
    }
  }
  caseInputs.sort((a, b) => (a.calcInputId < b.calcInputId ? -1 : a.calcInputId > b.calcInputId ? 1 : 0));

  // 4. Deal context (provenance-tagged; transcripts + CRM overview are UNTRUSTED).
  const dealChunks: ContextChunk[] = [];
  const dc = await repo.findFirstChild<DealContextRow>("DealContext", { businessCaseId });
  if (dc) {
    if (dc.accountOverview) dealChunks.push({ text: dc.accountOverview, provenance: "crm", ref: `deal_context:${dc.id}:overview`, trusted: false });
    if (dc.notes) dealChunks.push({ text: dc.notes, provenance: "user_authored", ref: `deal_context:${dc.id}:notes`, trusted: true });
    const transcripts = await repo.findManyChild<TranscriptRow>("CallTranscript", { dealContextId: dc.id }, { orderBy: { id: "asc" } });
    for (const t of transcripts) {
      dealChunks.push({ text: t.body, provenance: "transcript", ref: `transcript:${t.id}`, trusted: false });
    }
  }

  // 5. Similar cases (other accessible cases in the tenant, by shared card template ids).
  const allCases = await repo.findMany<BusinessCaseRow>("BusinessCase", ws, {}, { orderBy: { createdAt: "desc" } });
  const currentTemplateIds = new Set(cards.map((c) => c.templateUseCaseId));
  const similarCases: ContextBundle["similarCases"] = [];
  for (const bc of allCases) {
    if (bc.id === businessCaseId) continue;
    const scen = await repo.findFirst<{ id: string }>("Scenario", ws, { businessCaseId: bc.id });
    if (!scen) continue;
    const otherCards = await repo.findMany<CardRow>("UseCaseCard", ws, { scenarioId: scen.id });
    const shared = otherCards.map((c) => c.templateUseCaseId).filter((id) => currentTemplateIds.has(id));
    if (shared.length > 0) {
      similarCases.push({ businessCaseId: bc.id, name: bc.name, propertyTags: Array.from(new Set(shared)).sort() });
    }
  }
  similarCases.sort((a, b) => (a.businessCaseId < b.businessCaseId ? -1 : 1));

  // 6. ROI guardrail.
  const guardrailRow = await repo.findFirst<GuardrailRow>("RoiGuardrail", ws);
  const guardrail = guardrailRow ? { minRoi: guardrailRow.minRoi, maxRoi: guardrailRow.maxRoi } : null;

  return { businessCaseId, scenarioId, frameworkUseCases, globalInputs, caseInputs, dealChunks, similarCases, guardrail };
}
