/**
 * CA10 acceptance tests (spec 6 §8 G/H + backlog): CRM pull upsert + pagination, HubSpot orphan
 * skip, write-back shape, warehouse row-contract validation with per-row reject reasons, sync-run
 * counters, and BYOM admin-gate + SSRF + audit. Runs against the CA10 sandbox DB (tmp-ca10.db).
 */

import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/server/db/client";
import { buildFixture, resetDatabase } from "./fixtures/builder";
import { getRuntime } from "@/server/services/runtime";
import { type AuthContext } from "@/server/auth/types";
import { ForbiddenError } from "@/server/services/errors";
import { SsrfBlockedError } from "@/server/net/safeFetch";
import {
  createIntegration,
  mapWarehouseMetric,
  runCrmPull,
  writeBackBusinessCase,
  runWarehouseIngest,
  registerByom,
  parseSyncRunRejects,
} from "@/server/services/integrationService";
import { MockSnowflakeConnector, type RawWarehouseRow } from "@/server/integrations/warehouse/mockWarehouse";

const CA10_MODELS = [
  "Measurement",
  "WarehouseMetricMapping",
  "WarehouseSource",
  "SyncRun",
  "MockCrmWriteBack",
  "Secret",
  "ByomServer",
  "Integration",
  "Opportunity",
  "Account",
];

async function wipeCa10(): Promise<void> {
  await prisma.$executeRawUnsafe("PRAGMA foreign_keys=OFF");
  for (const model of CA10_MODELS) {
    const key = model.charAt(0).toLowerCase() + model.slice(1);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await (prisma as unknown as Record<string, { deleteMany(a: unknown): Promise<unknown> }>)[key]!.deleteMany({});
  }
  await prisma.$executeRawUnsafe("PRAGMA foreign_keys=ON");
}

beforeEach(async () => {
  await wipeCa10();
  await resetDatabase();
});

async function instanceInputId(workspaceId: string, cardId: string, refName: string): Promise<string> {
  const repo = getRuntime().repo;
  const calc = await repo.findFirst<{ id: string }>("Calculation", workspaceId, { useCaseCardId: cardId });
  if (!calc) throw new Error("card calc not found");
  const input = await repo.findFirstChild<{ id: string }>("CalcInput", { calculationId: calc.id, refName });
  if (!input) throw new Error(`input ${refName} not found`);
  return input.id;
}

// ── CRM pull ────────────────────────────────────────────────────────
describe("CRM pull (Salesforce fixture, registry-loaded)", () => {
  it("paginates fixtures into Accounts/Opportunities with derived status", async () => {
    const f = await buildFixture({ seed: "ca10-crm" });
    const integ = await createIntegration(f.ctx, { kind: "crm", connectorId: "salesforce" });
    const run = await runCrmPull(f.ctx, integ.id);

    expect(run.status).toBe("succeeded");
    expect(run.kind).toBe("crm_pull");
    // 3 accounts + 3 opportunities in the fixture, all applied (pagination iterated multiple pages).
    expect(run.rowsRead).toBe(6);
    expect(run.rowsApplied).toBe(6);
    expect(run.rowsRejected).toBe(0);

    const repo = getRuntime().repo;
    const accounts = await repo.findMany<{ name: string; crmExternalId: string }>("Account", f.workspaceId, {});
    expect(accounts).toHaveLength(3);
    const opps = await repo.findMany<{ name: string; status: string; crmExternalId: string }>("Opportunity", f.workspaceId, {});
    expect(opps).toHaveLength(3);
    const byExt = new Map(opps.map((o) => [o.crmExternalId, o.status]));
    expect(byExt.get("006SF000ContosoExp")).toBe("open");
    expect(byExt.get("006SF000FabrikamRoll")).toBe("won");
    expect(byExt.get("006SF000AdventureRen")).toBe("lost");
  });

  it("is idempotent — a second pull upserts rather than duplicating", async () => {
    const f = await buildFixture({ seed: "ca10-crm2" });
    const integ = await createIntegration(f.ctx, { kind: "crm", connectorId: "salesforce" });
    await runCrmPull(f.ctx, integ.id);
    await runCrmPull(f.ctx, integ.id);
    const repo = getRuntime().repo;
    expect(await repo.count("Account", f.workspaceId)).toBe(3);
    expect(await repo.count("Opportunity", f.workspaceId)).toBe(3);
  });
});

describe("CRM pull (HubSpot fixture)", () => {
  it("skips deals with no company association", async () => {
    const f = await buildFixture({ seed: "ca10-hs" });
    const integ = await createIntegration(f.ctx, { kind: "crm", connectorId: "hubspot" });
    const run = await runCrmPull(f.ctx, integ.id);
    const repo = getRuntime().repo;
    // 2 companies + 2 associated deals (the orphan deal is skipped by the connector).
    expect(await repo.count("Account", f.workspaceId)).toBe(2);
    expect(await repo.count("Opportunity", f.workspaceId)).toBe(2);
    expect(run.rowsRead).toBe(4);
  });
});

// ── CRM write-back ──────────────────────────────────────────────────
describe("CRM write-back shape", () => {
  it("appends the exact BusinessCaseWriteBack shape to MockCrmWriteBack", async () => {
    const f = await buildFixture({ seed: "ca10-wb" });
    const integ = await createIntegration(f.ctx, { kind: "crm", connectorId: "salesforce" });
    const { syncRun, payload } = await writeBackBusinessCase(f.ctx, {
      integrationId: integ.id,
      businessCaseId: f.businessCaseId,
      externalOpportunityId: "006SF000ContosoExp",
    });

    expect(syncRun.status).toBe("succeeded");
    expect(syncRun.kind).toBe("crm_writeback");
    // Exact field set of BusinessCaseWriteBack.
    expect(Object.keys(payload).sort()).toEqual(
      [
        "annualBenefit",
        "annualInvestment",
        "businessCaseId",
        "currency",
        "externalCollaboratorCount",
        "externalOpportunityId",
        "levelOfDetail",
        "name",
        "paybackMonths",
        "roiMultiple",
        "status",
        "url",
        "valueRealizedToDate",
        "visitCount",
      ].sort(),
    );
    expect(payload.externalOpportunityId).toBe("006SF000ContosoExp");
    expect(payload.businessCaseId).toBe(f.businessCaseId);
    expect(payload.currency).toBe("USD");
    expect(typeof payload.annualBenefit).toBe("number");

    const repo = getRuntime().repo;
    const rows = await repo.findMany<{ externalOpportunityId: string; payloadJson: Record<string, unknown> }>("MockCrmWriteBack", f.workspaceId, {});
    expect(rows).toHaveLength(1);
    expect(rows[0]!.externalOpportunityId).toBe("006SF000ContosoExp");
    expect(rows[0]!.payloadJson.externalRecordId).toBe("sf-writeback-006SF000ContosoExp");
    expect(rows[0]!.payloadJson.businessCaseId).toBe(f.businessCaseId);
  });
});

// ── Warehouse ingest ────────────────────────────────────────────────
describe("Warehouse ingest — row contract + reject reasons", () => {
  it("maps valid rows to warehouse measurements and rejects wrong-type/unmapped/non-monotonic", async () => {
    const f = await buildFixture({ seed: "ca10-wh" });
    const integ = await createIntegration(f.ctx, { kind: "warehouse", connectorId: "snowflake" });

    const minutesInput = await instanceInputId(f.workspaceId, f.cardIds[0]!, "minutes_saved");
    const dealsInput = await instanceInputId(f.workspaceId, f.cardIds[1]!, "deals_per_month");
    await mapWarehouseMetric(f.ctx, { scenarioId: f.baselineScenarioId, calcInputId: minutesInput, metricId: "minutes_saved_per_ticket" });
    await mapWarehouseMetric(f.ctx, { scenarioId: f.baselineScenarioId, calcInputId: dealsInput, metricId: "deals_per_month" });

    const run = await runWarehouseIngest(f.ctx, { integrationId: integ.id, scenarioId: f.baselineScenarioId });

    expect(run.status).toBe("succeeded");
    expect(run.rowsRead).toBe(7);
    expect(run.rowsApplied).toBe(4);
    expect(run.rowsRejected).toBe(3);

    const reasons = parseSyncRunRejects(run)
      .map((r) => r.reason)
      .sort();
    expect(reasons).toEqual(["non_monotonic_cursor", "unmapped_metric", "wrong_type"]);

    // Cursor advanced to the max cursor in the batch.
    expect(run.cursorAfter).toBe("2026-04-30T00:00:00Z");

    const repo = getRuntime().repo;
    const measurements = await repo.findMany<{ month: string; value: number; source: string }>("Measurement", f.workspaceId, { source: "warehouse" });
    expect(measurements).toHaveLength(4);
    for (const m of measurements) expect(m.source).toBe("warehouse");
    // The minutes input got 3 monthly points (01,02,03); deals input got 1 (01).
    const minutesMonths = measurements.filter((m) => m.value < 20).map((m) => m.month).sort();
    expect(minutesMonths).toEqual(["2026-01", "2026-02", "2026-03"]);
  });

  it("rejects a non-FLOAT64 value as wrong-type (injected connector)", async () => {
    const f = await buildFixture({ seed: "ca10-wh2" });
    const integ = await createIntegration(f.ctx, { kind: "warehouse", connectorId: "snowflake" });
    const minutesInput = await instanceInputId(f.workspaceId, f.cardIds[0]!, "minutes_saved");
    await mapWarehouseMetric(f.ctx, { scenarioId: f.baselineScenarioId, calcInputId: minutesInput, metricId: "m1" });

    const rows: RawWarehouseRow[] = [
      { account: "A", metricId: "m1", value: "12.5", measuredAt: "2026-01-31T00:00:00Z", cursor: "2026-01-31T00:00:00Z", period: "2026-01" },
      { account: "A", metricId: "m1", value: "NUMERIC_NOT_FLOAT", measuredAt: "2026-02-28T00:00:00Z", cursor: "2026-02-28T00:00:00Z", period: "2026-02" },
    ];
    const connector = new MockSnowflakeConnector(rows);
    const run = await runWarehouseIngest(f.ctx, { integrationId: integ.id, scenarioId: f.baselineScenarioId }, { warehouse: connector });

    expect(run.rowsRead).toBe(2);
    expect(run.rowsApplied).toBe(1);
    expect(run.rowsRejected).toBe(1);
    expect(parseSyncRunRejects(run)[0]!.reason).toBe("wrong_type");
  });
});

// ── BYOM ────────────────────────────────────────────────────────────
describe("BYOM registration — admin gate, SSRF, audit", () => {
  const publicResolver = { resolve: async () => ["93.184.216.34"] };

  it("registers a public https server (disabled by default) and audits byom.added", async () => {
    const f = await buildFixture({ seed: "ca10-byom" });
    const byom = await registerByom(f.ctx, { url: "https://mcp.partner.example/rpc", authKind: "bearer" }, { ssrf: publicResolver });
    expect(byom.enabled).toBe(false);
    expect(byom.protoVersion).toBe("2024-11-05");

    const repo = getRuntime().repo;
    const audits = await repo.findMany<{ action: string; outcome: string }>("AuditEvent", f.workspaceId, { action: "byom.added" });
    expect(audits.some((a) => a.outcome === "success")).toBe(true);
  });

  it("blocks a private/metadata target via the SSRF guard and audits ssrf.blocked", async () => {
    const f = await buildFixture({ seed: "ca10-byom2" });
    await expect(
      registerByom(f.ctx, { url: "https://metadata.internal/rpc" }, { ssrf: { resolve: async () => ["169.254.169.254"] } }),
    ).rejects.toBeInstanceOf(SsrfBlockedError);

    const repo = getRuntime().repo;
    const blocked = await repo.findMany<{ action: string }>("AuditEvent", f.workspaceId, { action: "ssrf.blocked" });
    expect(blocked.length).toBeGreaterThanOrEqual(1);
    // Nothing persisted.
    expect(await repo.count("ByomServer", f.workspaceId)).toBe(0);
  });

  it("rejects a non-admin caller (admin gate)", async () => {
    const f = await buildFixture({ seed: "ca10-byom3" });
    const memberCtx: AuthContext = { ...f.ctx, orgRole: "member" };
    await expect(registerByom(memberCtx, { url: "https://mcp.partner.example" }, { ssrf: publicResolver })).rejects.toBeInstanceOf(ForbiddenError);
    expect(await getRuntime().repo.count("ByomServer", f.workspaceId)).toBe(0);
  });

  it("stores an optional secret write-only (Secret row is ciphertext)", async () => {
    const f = await buildFixture({ seed: "ca10-byom4" });
    await registerByom(f.ctx, { url: "https://mcp.partner.example", secretPlaintext: "super-secret-key-1234" }, { ssrf: publicResolver });
    const repo = getRuntime().repo;
    const secrets = await repo.findMany<{ ciphertext: string }>("Secret", f.workspaceId, {});
    expect(secrets).toHaveLength(1);
    expect(secrets[0]!.ciphertext).not.toContain("super-secret-key");
  });
});
