/**
 * Northwind seed — database reset + deterministic row-hash (CA12).
 *
 * `resetSeedDatabase()` wipes every table the seed writes (children first, FK checks off) so a
 * re-seed reproduces byte-identical rows. `hashWorkspace()` canonically hashes the seeded DOMAIN
 * state (volatile wall-clock timestamps stripped, operational audit/event rows excluded) so
 * "seed twice → identical hash" is a one-line determinism assertion. Both are used by the seed
 * entry and by the golden-path e2e.
 */

import { prisma } from "../../src/server/db/client";
import type { TenantRepo } from "../../src/server/db/tenantRepo";
import { canonicalize } from "../../src/lib/canonicalize";

/** Deleted children-first so foreign keys never block the wipe. */
const WIPE_ORDER = [
  "AuditEvent",
  "DomainEvent",
  "WebhookDelivery",
  "ShareVisit",
  "ExternalCollaborator",
  "SharedLink",
  "ValueSummary",
  "MilestoneUseCase",
  "Milestone",
  "Measurement",
  "SurveyResponse",
  "CustomerSurvey",
  "InvestmentFee",
  "Investment",
  "RampPhase",
  "Phase",
  "Timeline",
  "ValueHypothesis",
  "DealContext",
  "BusinessCaseSummary",
  "Comment",
  "UseCaseCard",
  "Scenario",
  "BusinessCase",
  "Opportunity",
  "Account",
  "Total",
  "Subtotal",
  "CalculationGlobalInput",
  "CalcInput",
  "Calculation",
  "Note",
  "SupportingContent",
  "UseCaseProperty",
  "PropertyValue",
  "PropertyCategory",
  "UseCaseTemplate",
  "GlobalInput",
  "RoiGuardrail",
  "ValueFramework",
  "AclEntry",
  "TeamMembership",
  "Team",
  "Session",
  "AccessToken",
  "RefreshToken",
  "User",
  "Workspace",
];

export async function resetSeedDatabase(): Promise<void> {
  await prisma.$executeRawUnsafe("PRAGMA foreign_keys=OFF");
  for (const model of WIPE_ORDER) {
    const key = model.charAt(0).toLowerCase() + model.slice(1);
    const delegate = (prisma as unknown as Record<string, { deleteMany(a: unknown): Promise<unknown> }>)[key];
    if (delegate) await delegate.deleteMany({});
  }
  await prisma.$executeRawUnsafe("PRAGMA foreign_keys=ON");
}

/** Server-assigned wall-clock fields excluded from the determinism hash. */
const VOLATILE = new Set([
  "createdAt", "updatedAt", "timestamp", "computedAt", "startedAt", "finishedAt",
  "asOfDate", "closeDate", "decidedAt", "verifiedAt", "expiresAt", "revokedAt",
  "hash", "prevHash", "seq",
]);

function rowHash(row: Record<string, unknown>): string {
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    if (VOLATILE.has(k)) continue;
    clean[k] = v instanceof Date ? "<date>" : v;
  }
  return canonicalize(clean);
}

/** Workspace-scoped models hashed directly (stable id order). */
const WS_MODELS = [
  "User", "ValueFramework", "GlobalInput", "RoiGuardrail",
  "Account", "Opportunity",
  "Calculation", "CalcInput",
  "BusinessCase", "Scenario", "UseCaseCard",
  "Measurement", "Milestone",
  "SharedLink", "ExternalCollaborator",
  "BusinessCaseSummary",
];

/**
 * Canonical hash of the seeded domain state for one workspace. Covers workspace-scoped models plus
 * the parent-keyed children (Subtotal/Total per calc, Investment/fees per scenario, ValueHypothesis
 * per case, ValueSummary per scenario). Deterministic across runs when ids/dates are seeded.
 */
export async function hashWorkspace(repo: TenantRepo, workspaceId: string): Promise<string> {
  const parts: string[] = [];

  for (const model of WS_MODELS) {
    const rows = await repo.findMany<Record<string, unknown>>(model, workspaceId, {}, { orderBy: { id: "asc" } });
    parts.push(`${model}:[${rows.map(rowHash).join(",")}]`);
  }

  const calcs = await repo.findMany<{ id: string }>("Calculation", workspaceId, {}, { orderBy: { id: "asc" } });
  for (const c of calcs) {
    const subs = await repo.findManyChild<Record<string, unknown>>("Subtotal", { calculationId: c.id }, { orderBy: { id: "asc" } });
    const tots = await repo.findManyChild<Record<string, unknown>>("Total", { calculationId: c.id }, { orderBy: { id: "asc" } });
    parts.push(`Subtotal(${c.id}):[${subs.map(rowHash).join(",")}]`);
    parts.push(`Total(${c.id}):[${tots.map(rowHash).join(",")}]`);
  }

  const scenarios = await repo.findMany<{ id: string }>("Scenario", workspaceId, {}, { orderBy: { id: "asc" } });
  for (const s of scenarios) {
    const inv = await repo.findFirstChild<{ id: string }>("Investment", { scenarioId: s.id });
    if (inv) {
      const fees = await repo.findManyChild<Record<string, unknown>>("InvestmentFee", { investmentId: inv.id }, { orderBy: { id: "asc" } });
      parts.push(`Investment(${s.id}):${rowHash(inv)}:[${fees.map(rowHash).join(",")}]`);
    }
    const vs = await repo.findFirstChild<Record<string, unknown>>("ValueSummary", { scenarioId: s.id });
    if (vs) parts.push(`ValueSummary(${s.id}):${rowHash(vs)}`);
  }

  const cases = await repo.findMany<{ id: string }>("BusinessCase", workspaceId, {}, { orderBy: { id: "asc" } });
  for (const bc of cases) {
    const vh = await repo.findFirstChild<Record<string, unknown>>("ValueHypothesis", { businessCaseId: bc.id });
    if (vh) parts.push(`ValueHypothesis(${bc.id}):${rowHash(vh)}`);
  }

  return canonicalize(parts);
}
