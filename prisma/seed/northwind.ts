/**
 * Northwind seed — orchestrator (CA12). Configures a DETERMINISTIC runtime (fixed clock at
 * 2026-07-01, seeded idGen) and builds the entire demo workspace through the CA3–CA11 service
 * layer, then drains the outbox to populate the analytics read model.
 *
 * The result is fully reproducible: two runs against a fresh DB emit byte-identical domain rows
 * (verified via `hashWorkspace`). This module is imported by both `seed.ts` (the `npm run seed`
 * entry) and the golden-path e2e, so the demo, the docs, and the tests can never drift.
 *
 * Dev-autologin identity: the seed writes Northwind FIRST, so it is the earliest workspace, and its
 * owner (`admin@northwind.example`) is the earliest owner/admin user — exactly what
 * `buildAuthContext`'s dev-autologin resolves to. Booting with `OPENVALUE_DEV_AUTOLOGIN=1` lands
 * the demo user in this workspace with this data.
 */

import { createDefaultTenantRepo, type TenantRepo } from "../../src/server/db/tenantRepo";
import { fixedClock } from "../../src/lib/clock";
import { seededIdGen } from "../../src/lib/ids";
import { ProvisionalAuditWriter } from "../../src/server/audit/types";
import { configureRuntime, getRuntime } from "../../src/server/services/runtime";
import { systemContext, type AuthContext } from "../../src/server/auth/types";
import { createFramework } from "../../src/server/services/frameworkService";
import { createUseCase, instantiateUseCase } from "../../src/server/services/useCaseService";
import { createTemplateCalculation } from "../../src/server/services/calculationService";
import { createBusinessCase } from "../../src/server/services/businessCaseService";
import { seedFramework } from "./framework";
import { seedAccounts, seedPreSaleCase } from "./cases";
import { seedTrackedTemplate, seedBelowEstimateCase, seedMatureCase } from "./realization";
import { rebuildAnalytics } from "./analytics";
import { hashWorkspace, resetSeedDatabase } from "./reset";

const SEED = "northwind";
/** 2026-07-01T00:00:00Z — the deterministic "now" every seeded write sees. */
const SEED_CLOCK_MS = Date.UTC(2026, 6, 1, 0, 0, 0);

export interface SeedResult {
  workspaceId: string;
  adminUserId: string;
  hash: string;
  counts: {
    useCases: number;
    accounts: number;
    opportunities: number;
    businessCases: number;
    measurements: number;
    summaryRows: number;
  };
  figures: {
    belowRealizedToDateMinor: number;
    belowEstimatedToDateMinor: number;
    matureRealizedToDateMinor: number;
    matureEstimatedToDateMinor: number;
  };
  decoyWorkspaceId: string;
}

/** Configure the deterministic runtime shared by every seeded service call. Returns the repo. */
export function configureSeedRuntime(seed = SEED): TenantRepo {
  const repo = createDefaultTenantRepo();
  configureRuntime({
    repo,
    clock: fixedClock(SEED_CLOCK_MS),
    idGen: seededIdGen(seed),
    audit: new ProvisionalAuditWriter(),
  });
  return repo;
}

/** Create a workspace + owner user (base identity rows no CA3 service owns) on a base id stream. */
async function seedWorkspace(
  repo: TenantRepo,
  baseIdGen: { next(): string },
  opts: { name: string; slug: string; adminEmail: string; adminName: string },
): Promise<{ workspaceId: string; adminUserId: string; ctx: AuthContext }> {
  const workspaceId = baseIdGen.next();
  await repo.createChild("Workspace", { id: workspaceId, name: opts.name, slug: opts.slug, defaultCurrency: "USD" });
  const adminUserId = baseIdGen.next();
  await repo.create("User", workspaceId, {
    id: adminUserId,
    email: opts.adminEmail,
    name: opts.adminName,
    orgRole: "owner",
    canEditFramework: true,
    status: "active",
  });
  const ctx: AuthContext = { ...systemContext(workspaceId, "seed"), principal: { type: "user", id: adminUserId } };
  return { workspaceId, adminUserId, ctx };
}

/** A tiny second tenant (Org B) for cross-tenant probe suites. Minimal but real. */
async function seedDecoyTenant(repo: TenantRepo, baseIdGen: { next(): string }): Promise<string> {
  const { ctx } = await seedWorkspace(repo, baseIdGen, {
    name: "Globex Decoy",
    slug: "globex-decoy",
    adminEmail: "admin@globex.example",
    adminName: "Gil Decoy",
  });
  await createFramework(ctx, { name: "Globex Framework" });
  const uc = await createUseCase(ctx, { name: "Decoy savings", valueCategory: "cost" });
  await createTemplateCalculation(ctx, {
    useCaseId: uc.id,
    name: "Decoy calc",
    inputs: [{ refName: "units", displayName: "Units", type: "Number", valueNumber: 100, highlighted: true }],
    subtotals: [{ name: "Sub", refName: "sub", ast: { kind: "binop", op: "*", left: { kind: "ref", refName: "units" }, right: { kind: "num", value: 10 } }, isPrimary: true }],
    totals: [{ name: "Total", refName: "total", ast: { kind: "ref", refName: "sub" } }],
  });
  const bc = await createBusinessCase(ctx, { name: "Globex Internal Case", ownerUserId: ctx.principal.id });
  await instantiateUseCase(ctx, { scenarioId: bc.baselineScenario.id, templateUseCaseId: uc.id, order: 0 });
  return ctx.workspaceId;
}

/**
 * Build the full Northwind demo (and the Org B decoy) deterministically. Assumes the DB is already
 * empty — the entry point calls `resetSeedDatabase()` first. Returns counts + hash for reporting.
 */
export async function seedNorthwind(): Promise<SeedResult> {
  const repo = configureSeedRuntime();
  // Base id stream for rows no CA3 service owns (Workspace/User/Account/Opportunity/SharedLink).
  const baseIdGen = seededIdGen(`${SEED}:base`);

  // 1. Workspace + admin (Northwind FIRST → earliest → dev-autologin target).
  const { workspaceId, adminUserId, ctx } = await seedWorkspace(repo, baseIdGen, {
    name: "Northwind Analytics",
    slug: "northwind-analytics",
    adminEmail: "admin@northwind.example",
    adminName: "Nora Admin",
  });

  // 2. Framework (guardrail + shared global + 5 use cases incl. linked-input DAG) + tracked template.
  const fw = await seedFramework(ctx);
  const tracked = await seedTrackedTemplate(ctx);

  // 3. CRM accounts/opportunities.
  const accounts = await seedAccounts(ctx, baseIdGen);

  // 4. Three business cases at different lifecycle stages.
  await seedPreSaleCase(ctx, fw, accounts, adminUserId, baseIdGen);
  const below = await seedBelowEstimateCase(ctx, {
    opportunityId: accounts.fabrikamOppId,
    ownerUserId: adminUserId,
    templateUseCaseId: tracked.useCaseId,
  });
  const mature = await seedMatureCase(ctx, {
    opportunityId: accounts.adventureOppId,
    ownerUserId: adminUserId,
    templateUseCaseId: tracked.useCaseId,
  });

  // 5. Rebuild the analytics read model (BusinessCaseSummary) from the outbox.
  const analytics = await rebuildAnalytics(workspaceId);

  // 6. Org B decoy for cross-tenant probes (built AFTER Northwind so it never perturbs it).
  const decoyWorkspaceId = await seedDecoyTenant(repo, baseIdGen);

  // Counts + determinism hash (Northwind only).
  const rt = getRuntime();
  // UseCaseTemplate is parent-keyed (frameworkId), so count via the child accessor.
  const templates = await rt.repo.findManyChild<{ id: string }>("UseCaseTemplate", { frameworkId: fw.frameworkId });
  const counts = {
    useCases: templates.length,
    accounts: await rt.repo.count("Account", workspaceId, {}),
    opportunities: await rt.repo.count("Opportunity", workspaceId, {}),
    businessCases: await rt.repo.count("BusinessCase", workspaceId, {}),
    measurements: await rt.repo.count("Measurement", workspaceId, {}),
    summaryRows: analytics.summaryRows,
  };

  const hash = await hashWorkspace(rt.repo, workspaceId);

  return {
    workspaceId,
    adminUserId,
    hash,
    counts,
    figures: {
      belowRealizedToDateMinor: below.realizedToDateMinor,
      belowEstimatedToDateMinor: below.estimatedToDateMinor,
      matureRealizedToDateMinor: mature.realizedToDateMinor,
      matureEstimatedToDateMinor: mature.estimatedToDateMinor,
    },
    decoyWorkspaceId,
  };
}

/** Reset the DB then seed. Used by the `npm run seed` entry and re-runnable in tests. */
export async function resetAndSeedNorthwind(): Promise<SeedResult> {
  await resetSeedDatabase();
  return seedNorthwind();
}
