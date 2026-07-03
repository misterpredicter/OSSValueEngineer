/**
 * Programmatic test-fixture builder (CA3). Distinct from the CA12 Northwind demo seed: this is
 * the minimal, deterministic graph every workstream's tests build on —
 *   workspace + owner user + framework + 1 global input + 2 use cases (with real simple ASTs)
 *   + business case + baseline scenario + 2 instantiated cards + baseline investment.
 *
 * Determinism: the runtime is configured with `fixedClock` + `seededIdGen`, so two builds with
 * the same seed produce byte-identical ids and business data. (Prisma-managed `@updatedAt` and
 * `@default(now())` timestamps are wall-clock and therefore excluded from determinism hashing —
 * see `rowHash` below; every id and every domain value is deterministic.)
 *
 * Tests are exempt from the raw-Prisma import ban, so this file may reach the client for
 * workspace/user setup (no CA3 service owns those) and for DB reset between determinism runs.
 */

import { prisma } from "@/server/db/client";
import { createDefaultTenantRepo, type TenantRepo } from "@/server/db/tenantRepo";
import { fixedClock } from "@/lib/clock";
import { seededIdGen } from "@/lib/ids";
import { canonicalize } from "@/lib/canonicalize";
import { ProvisionalAuditWriter } from "@/server/audit/types";
import { configureRuntime } from "@/server/services/runtime";
import { systemContext, type AuthContext } from "@/server/auth/types";
import { createFramework } from "@/server/services/frameworkService";
import { createUseCase } from "@/server/services/useCaseService";
import { createTemplateCalculation } from "@/server/services/calculationService";
import { createGlobalInput } from "@/server/services/globalInputService";
import { createBusinessCase } from "@/server/services/businessCaseService";
import { instantiateUseCase } from "@/server/services/useCaseService";
import { setInvestment } from "@/server/services/investmentService";
import type { AstNode } from "@/server/services/astShape";

// small AST constructors for readable fixtures
const num = (value: number): AstNode => ({ kind: "num", value });
const ref = (refName: string): AstNode => ({ kind: "ref", refName });
const mul = (left: AstNode, right: AstNode): AstNode => ({ kind: "binop", op: "*", left, right });
const div = (left: AstNode, right: AstNode): AstNode => ({ kind: "binop", op: "/", left, right });

export interface Fixture {
  workspaceId: string;
  userId: string;
  ctx: AuthContext;
  frameworkId: string;
  globalInputId: string;
  useCaseIds: string[];
  templateCalcIds: string[];
  businessCaseId: string;
  baselineScenarioId: string;
  cardIds: string[];
}

/** Configure a deterministic runtime and return the repo bound to it. */
export function configureDeterministicRuntime(seed: string): TenantRepo {
  const repo = createDefaultTenantRepo();
  configureRuntime({
    repo,
    clock: fixedClock(),
    idGen: seededIdGen(seed),
    audit: new ProvisionalAuditWriter(),
  });
  return repo;
}

export async function buildFixture(opts: { seed?: string } = {}): Promise<Fixture> {
  const seed = opts.seed ?? "ov-fixture";
  const repo = configureDeterministicRuntime(seed);
  const idGen = seededIdGen(`${seed}:base`); // separate stream for pre-service rows

  // Workspace + owner user (no CA3 service owns these base identity rows).
  const workspaceId = idGen.next();
  await repo.createChild("Workspace", {
    id: workspaceId,
    name: `Northwind ${seed}`,
    slug: `northwind-${seed}`,
    defaultCurrency: "USD",
  });
  const userId = idGen.next();
  await repo.create("User", workspaceId, {
    id: userId,
    email: `owner@${seed}.example`,
    name: "Fixture Owner",
    orgRole: "owner",
    canEditFramework: true,
  });

  const ctx: AuthContext = { ...systemContext(workspaceId, "seed"), principal: { type: "user", id: userId } };

  // Framework + shared global input.
  const framework = await createFramework(ctx, { name: "Northwind Value Framework" });
  const globalInput = await createGlobalInput(ctx, {
    name: "Fully-loaded hourly cost",
    type: "Currency",
    valueMinor: 7500, // $75.00
    isBenchmark: true,
    sampleSize: 120,
  });

  // Use case 1 — cost: reduce support handling cost (linked to the hourly-cost global input).
  const uc1 = await createUseCase(ctx, { name: "Reduce support handling cost", valueCategory: "cost" });
  const calc1 = await createTemplateCalculation(ctx, {
    useCaseId: uc1.id,
    name: "Support handling savings",
    inputs: [
      { refName: "tickets_per_month", displayName: "Tickets per month", type: "Number", valueNumber: 4000 },
      { refName: "minutes_saved", displayName: "Minutes saved per ticket", type: "Number", valueNumber: 5 },
      { refName: "hourly_cost", displayName: "Fully-loaded hourly cost", type: "Currency", globalInputId: globalInput.id, highlighted: true },
    ],
    subtotals: [
      { name: "Hours saved / month", refName: "hours_saved", ast: div(mul(ref("tickets_per_month"), ref("minutes_saved")), num(60)), isPrimary: true },
    ],
    totals: [
      { name: "Annual savings", refName: "annual_savings", ast: mul(mul(ref("hours_saved"), ref("hourly_cost")), num(12)) },
    ],
  });

  // Use case 2 — revenue: increase upsell revenue.
  const uc2 = await createUseCase(ctx, { name: "Increase upsell revenue", valueCategory: "revenue" });
  const calc2 = await createTemplateCalculation(ctx, {
    useCaseId: uc2.id,
    name: "Upsell uplift",
    inputs: [
      { refName: "deals_per_month", displayName: "Deals per month", type: "Number", valueNumber: 50, highlighted: true },
      { refName: "avg_uplift", displayName: "Average uplift", type: "Currency", valueMinor: 20000 },
    ],
    subtotals: [
      { name: "Monthly uplift", refName: "monthly_uplift", ast: mul(ref("deals_per_month"), ref("avg_uplift")), isPrimary: true },
    ],
    totals: [
      { name: "Annual uplift", refName: "annual_uplift", ast: mul(ref("monthly_uplift"), num(12)) },
    ],
  });

  // Business case + baseline scenario, then instantiate both use cases as cards.
  const bc = await createBusinessCase(ctx, { name: "Contoso Expansion", ownerUserId: userId });
  const card1 = await instantiateUseCase(ctx, { scenarioId: bc.baselineScenario.id, templateUseCaseId: uc1.id, order: 0 });
  const card2 = await instantiateUseCase(ctx, { scenarioId: bc.baselineScenario.id, templateUseCaseId: uc2.id, order: 1 });

  await setInvestment(ctx, {
    scenarioId: bc.baselineScenario.id,
    fees: [{ name: "Platform license", feeType: "recurring", interval: "year", yearValuesMinor: [1200000] }],
  });

  void repo;
  return {
    workspaceId,
    userId,
    ctx,
    frameworkId: framework.id,
    globalInputId: globalInput.id,
    useCaseIds: [uc1.id, uc2.id],
    templateCalcIds: [calc1.id, calc2.id],
    businessCaseId: bc.businessCase.id,
    baselineScenarioId: bc.baselineScenario.id,
    cardIds: [card1.id, card2.id],
  };
}

/** Timestamp/volatile fields excluded from determinism hashing (server-assigned, wall-clock). */
const VOLATILE = new Set(["createdAt", "updatedAt", "timestamp", "computedAt", "startedAt", "finishedAt", "asOfDate", "closeDate", "decidedAt"]);

/** Canonical hash of a row with volatile timestamp fields stripped. */
export function rowHash(row: Record<string, unknown>): string {
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    if (VOLATILE.has(k)) continue;
    clean[k] = v instanceof Date ? "<date>" : v;
  }
  return canonicalize(clean);
}

/**
 * Collect a stable, hashable snapshot of the domain rows the builder writes for one workspace.
 * Ordered deterministically so the concatenated hash is stable.
 */
export async function snapshotWorkspace(repo: TenantRepo, workspaceId: string): Promise<string> {
  const parts: string[] = [];
  const tenantModels = [
    "User",
    "ValueFramework",
    "GlobalInput",
    "Calculation",
    "CalcInput",
    "BusinessCase",
    "Scenario",
    "UseCaseCard",
  ];
  for (const model of tenantModels) {
    const rows = await repo.findMany<Record<string, unknown>>(model, workspaceId, {}, { orderBy: { id: "asc" } });
    parts.push(`${model}:[${rows.map(rowHash).join(",")}]`);
  }
  // parent-keyed children (no workspaceId): fetch via the framework/card ids present.
  const calcs = await repo.findMany<{ id: string }>("Calculation", workspaceId, {}, { orderBy: { id: "asc" } });
  for (const c of calcs) {
    const subs = await repo.findManyChild<Record<string, unknown>>("Subtotal", { calculationId: c.id }, { orderBy: { id: "asc" } });
    const tots = await repo.findManyChild<Record<string, unknown>>("Total", { calculationId: c.id }, { orderBy: { id: "asc" } });
    parts.push(`Subtotal(${c.id}):[${subs.map(rowHash).join(",")}]`);
    parts.push(`Total(${c.id}):[${tots.map(rowHash).join(",")}]`);
  }
  return canonicalize(parts);
}

/** Models the builder writes into — deleted (children first) to reset between determinism runs. */
const WIPE_ORDER = [
  "AuditEvent",
  "DomainEvent",
  "InvestmentFee",
  "Investment",
  "Total",
  "Subtotal",
  "CalcInput",
  "Calculation",
  "UseCaseCard",
  "Scenario",
  "BusinessCase",
  "CalculationGlobalInput",
  "UseCaseTemplate",
  "GlobalInput",
  "ValueFramework",
  "User",
  "Workspace",
];

/** Delete every row the builder could have written (FK checks off), for a clean rebuild. */
export async function resetDatabase(): Promise<void> {
  await prisma.$executeRawUnsafe("PRAGMA foreign_keys=OFF");
  for (const model of WIPE_ORDER) {
    const key = model.charAt(0).toLowerCase() + model.slice(1);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await (prisma as unknown as Record<string, { deleteMany(a: unknown): Promise<unknown> }>)[key]!.deleteMany({});
  }
  await prisma.$executeRawUnsafe("PRAGMA foreign_keys=ON");
}
