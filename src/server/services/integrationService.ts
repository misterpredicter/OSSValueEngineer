/**
 * integrationService (CA10) — the tenancy/secret/sync-lifecycle owner over the connector layer
 * (`src/server/integrations/**`). Connectors are pure fixture readers; THIS service applies auth
 * (`can()`), persists through `TenantRepo`, records `SyncRun` telemetry, maps warehouse metrics to
 * realization inputs, appends CRM write-backs, and registers BYOM servers behind the SSRF guard.
 *
 * Design decisions:
 *  - CRM pull upserts `Account`/`Opportunity` by `crmExternalId` (CRM stays authoritative — spec 6
 *    §4.4). Currency arrives in minor units from the connector.
 *  - Warehouse ingest writes `Measurement(source='warehouse')` through `measurementService` so the
 *    same validated, audited write path runs; rows are rejected (counted, with reasons) for
 *    wrong-type (non-FLOAT64), unmapped metric, or a non-monotonic per-(account,metric) cursor.
 *  - `SyncRun` is operational telemetry written directly through the repo; per-row reject reasons
 *    are packed into `errorMessage` as JSON (a dedicated `detailsJson` column is requested in
 *    NEEDS-SCHEMA.md; this is the interim adapter).
 *  - BYOM registration is admin-only, SSRF-validated via `validateOutboundUrl`, secret stored
 *    write-only via `secretService`, and external calls are DISABLED by default (`enabled=false`).
 */

import { z } from "zod";
import { runMutation, type DomainEventInput } from "./kernel";
import { can, type AuthContext } from "../auth/types";
import { ForbiddenError, NotFoundError, ValidationError } from "./errors";
import { getRuntime } from "./runtime";
import { recordMeasurement } from "./measurementService";
import { setSecret } from "./secretService";
import { validateOutboundUrl, SsrfBlockedError, type SafeFetchDeps } from "../net/safeFetch";
import { loadCrmConnector, loadWarehouseConnector } from "../integrations/registry";
import type { CrmConnector, WarehouseConnector, BusinessCaseWriteBack } from "../integrations/types";

// ── row shapes (as read from the tenant repo) ───────────────────────
interface IntegrationRow {
  id: string;
  workspaceId: string;
  kind: string;
  connectorId: string;
  status: string;
  configJson: unknown;
  hasSecret: boolean;
  cadenceSeconds: number;
}
interface WarehouseSourceRow {
  id: string;
  connectorId: string;
  cursor: string | null;
}
interface AccountRow {
  id: string;
  crmExternalId: string | null;
}
interface OpportunityRow {
  id: string;
  crmExternalId: string | null;
}
interface MappingRow {
  id: string;
  scenarioId: string;
  calcInputId: string;
  metricId: string;
}
interface BusinessCaseRow {
  id: string;
  name: string;
  currency: string;
  levelOfDetail: string;
  opportunityId: string | null;
}
interface SummaryRow {
  annualBenefitMinor: number;
  annualInvestmentMinor: number;
  roi: number | null;
  paybackMonths: number | null;
  externalCollaborators: number;
  numberOfVisits: number;
  valueRealizedToDateMinor: number;
  status: string | null;
}
interface SyncRunRow {
  id: string;
  connectorId: string;
  kind: string;
  status: string;
  rowsRead: number;
  rowsApplied: number;
  rowsRejected: number;
  cursorBefore: string | null;
  cursorAfter: string | null;
  errorCode: string | null;
  errorMessage: string | null;
}

export interface RejectDetail {
  reason: "wrong_type" | "unmapped_metric" | "non_monotonic_cursor";
  metricId: string;
  account: string;
  cursor: string;
}

// ═══════════════════════════════════════════════════════════════════
// Integration lifecycle
// ═══════════════════════════════════════════════════════════════════

const createIntegrationSchema = z.object({
  kind: z.enum(["crm", "warehouse", "byom"]),
  connectorId: z.string().min(1),
  configJson: z.record(z.unknown()).optional(),
  cadenceSeconds: z.number().int().positive().optional(),
});
export type CreateIntegrationArgs = z.infer<typeof createIntegrationSchema>;

export async function createIntegration(ctx: AuthContext, args: CreateIntegrationArgs): Promise<IntegrationRow> {
  return runMutation<CreateIntegrationArgs, IntegrationRow>({
    ctx,
    permission: "admin",
    object: null,
    action: "integration.connected",
    auditObjectType: "Integration",
    schema: createIntegrationSchema,
    rawArgs: args,
    mutate: async (tx, a, rt) => {
      const id = rt.idGen.next();
      const row = await tx.create<IntegrationRow>("Integration", ctx.workspaceId, {
        id,
        kind: a.kind,
        connectorId: a.connectorId,
        status: "connected",
        configJson: a.configJson ?? {},
        hasSecret: false,
        cadenceSeconds: a.cadenceSeconds ?? 900,
      });
      // Warehouse integrations carry a cursor row for incremental ingest.
      if (a.kind === "warehouse") {
        await tx.create("WarehouseSource", ctx.workspaceId, {
          id: rt.idGen.next(),
          connectorId: a.connectorId,
          cursor: null,
        });
      }
      return {
        result: row,
        objectId: id,
        afterRef: `Integration:${id}`,
        events: [{ type: "integration.connected", entityType: "Integration", entityId: id, payload: { kind: a.kind, connectorId: a.connectorId } }],
      };
    },
  }) as Promise<IntegrationRow>;
}

// ═══════════════════════════════════════════════════════════════════
// Warehouse metric mapping
// ═══════════════════════════════════════════════════════════════════

const mapMetricSchema = z.object({
  scenarioId: z.string().min(1),
  calcInputId: z.string().min(1),
  metricId: z.string().min(1),
});
export type MapMetricArgs = z.infer<typeof mapMetricSchema>;

export async function mapWarehouseMetric(ctx: AuthContext, args: MapMetricArgs): Promise<MappingRow> {
  return runMutation<MapMetricArgs, MappingRow>({
    ctx,
    permission: "edit",
    object: { type: "Scenario", id: args.scenarioId },
    action: "warehouse.metric_mapped",
    auditObjectType: "WarehouseMetricMapping",
    schema: mapMetricSchema,
    rawArgs: args,
    mutate: async (tx, a, rt) => {
      await tx.findByIdOrThrow("Scenario", ctx.workspaceId, a.scenarioId);
      await tx.findByIdOrThrow("CalcInput", ctx.workspaceId, a.calcInputId);
      const id = rt.idGen.next();
      const row = await tx.create<MappingRow>("WarehouseMetricMapping", ctx.workspaceId, {
        id,
        scenarioId: a.scenarioId,
        calcInputId: a.calcInputId,
        metricId: a.metricId,
      });
      return {
        result: row,
        objectId: id,
        events: [{ type: "warehouse.metric_mapped", entityType: "WarehouseMetricMapping", entityId: id, payload: { metricId: a.metricId } }],
      };
    },
  }) as Promise<MappingRow>;
}

// ═══════════════════════════════════════════════════════════════════
// SyncRun helper
// ═══════════════════════════════════════════════════════════════════

interface SyncOutcome {
  rowsRead: number;
  rowsApplied: number;
  rowsRejected: number;
  cursorAfter?: string | null;
  rejects?: RejectDetail[];
  errorCode?: string;
  errorMessage?: string;
}

/**
 * Wrap a sync body in the `SyncRun` lifecycle: create a `running` row, run the body, then finalize
 * to `succeeded` or `failed` with counters, cursor, and per-row reject reasons. Emits one audit
 * event for the run. The caller has already `can()`-gated the operation.
 */
async function withSyncRun(
  ctx: AuthContext,
  meta: { connectorId: string; kind: string; cursorBefore: string | null },
  body: () => Promise<SyncOutcome>,
): Promise<SyncRunRow> {
  const rt = getRuntime();
  const runId = rt.idGen.next();
  await rt.repo.create<SyncRunRow>("SyncRun", ctx.workspaceId, {
    id: runId,
    connectorId: meta.connectorId,
    kind: meta.kind,
    status: "running",
    rowsRead: 0,
    rowsApplied: 0,
    rowsRejected: 0,
    cursorBefore: meta.cursorBefore,
  });

  let outcome: SyncOutcome;
  let status = "succeeded";
  try {
    outcome = await body();
    if (outcome.errorCode) status = "failed";
  } catch (err) {
    status = "failed";
    outcome = {
      rowsRead: 0,
      rowsApplied: 0,
      rowsRejected: 0,
      errorCode: err instanceof Error ? err.name : "error",
      errorMessage: err instanceof Error ? err.message : String(err),
    };
  }

  // Pack per-row reject reasons into errorMessage (interim; see NEEDS-SCHEMA.md for detailsJson).
  const detailsPayload =
    outcome.rejects && outcome.rejects.length > 0
      ? JSON.stringify({ rejects: outcome.rejects.slice(0, 100), ...(outcome.errorMessage ? { error: outcome.errorMessage } : {}) })
      : outcome.errorMessage ?? null;

  const finished = await rt.repo.updateById<SyncRunRow>("SyncRun", ctx.workspaceId, runId, {
    status,
    finishedAt: rt.clock.date(),
    rowsRead: outcome.rowsRead,
    rowsApplied: outcome.rowsApplied,
    rowsRejected: outcome.rowsRejected,
    cursorAfter: outcome.cursorAfter ?? meta.cursorBefore,
    errorCode: outcome.errorCode ?? null,
    errorMessage: detailsPayload,
  });

  await rt.audit.write(
    rt.repo,
    {
      workspaceId: ctx.workspaceId,
      actorType: ctx.principal.type,
      actorId: ctx.principal.id,
      onBehalfOf: ctx.principal.onBehalfOf ?? null,
      action: "integration.sync",
      objectType: "SyncRun",
      objectId: runId,
      outcome: status === "succeeded" ? "success" : "error",
      surface: ctx.via,
      scopesUsed: ctx.scopes.join(" ") || null,
      afterRef: `SyncRun:${runId}`,
    },
    { clock: rt.clock, idGen: rt.idGen },
  );

  return finished;
}

// ═══════════════════════════════════════════════════════════════════
// CRM pull
// ═══════════════════════════════════════════════════════════════════

export interface SyncDeps {
  crm?: CrmConnector;
  warehouse?: WarehouseConnector;
}

/** Pull CRM accounts + opportunities into the tenant, paginating the connector by cursor. */
export async function runCrmPull(ctx: AuthContext, integrationId: string, deps: SyncDeps = {}): Promise<SyncRunRow> {
  const rt = getRuntime();
  const integration = await rt.repo.findById<IntegrationRow>("Integration", ctx.workspaceId, integrationId);
  if (!integration) throw new NotFoundError("Integration", integrationId);
  if (!can(ctx, "admin", { type: "Integration", id: integrationId })) throw new ForbiddenError("admin", "Integration");

  const connector = deps.crm ?? (await loadCrmConnector(integration.connectorId));

  return withSyncRun(ctx, { connectorId: integration.connectorId, kind: "crm_pull", cursorBefore: null }, async () => {
    let rowsRead = 0;
    let rowsApplied = 0;

    // Accounts first (opportunities reference them).
    let cursor: string | undefined;
    do {
      const page = await connector.pullAccounts(cursor);
      for (const acct of page.records) {
        rowsRead++;
        const existing = await rt.repo.findFirst<AccountRow>("Account", ctx.workspaceId, { crmExternalId: acct.externalId });
        const data = {
          name: acct.name,
          industry: acct.industry ?? null,
          numberOfEmployees: acct.numberOfEmployees ?? null,
          annualRevenueMinor: acct.annualRevenueMinor ?? null,
          crmExternalId: acct.externalId,
        };
        if (existing) await rt.repo.updateById("Account", ctx.workspaceId, existing.id, data);
        else await rt.repo.create("Account", ctx.workspaceId, { id: rt.idGen.next(), ...data });
        rowsApplied++;
      }
      cursor = page.nextCursor;
    } while (cursor);

    // Opportunities.
    cursor = undefined;
    do {
      const page = await connector.pullOpportunities(cursor);
      for (const opp of page.records) {
        rowsRead++;
        const account = await rt.repo.findFirst<AccountRow>("Account", ctx.workspaceId, { crmExternalId: opp.accountExternalId });
        if (!account) continue; // account not yet imported — skip (not counted as applied)
        const existing = await rt.repo.findFirst<OpportunityRow>("Opportunity", ctx.workspaceId, { crmExternalId: opp.externalId });
        const data = {
          accountId: account.id,
          name: opp.name,
          amountMinor: opp.amountMinor ?? null,
          currency: opp.currency,
          stage: opp.stage ?? null,
          status: opp.status ?? null,
          closeDate: opp.closeDate ? new Date(opp.closeDate) : null,
          crmExternalId: opp.externalId,
        };
        if (existing) await rt.repo.updateById("Opportunity", ctx.workspaceId, existing.id, data);
        else await rt.repo.create("Opportunity", ctx.workspaceId, { id: rt.idGen.next(), ...data });
        rowsApplied++;
      }
      cursor = page.nextCursor;
    } while (cursor);

    return { rowsRead, rowsApplied, rowsRejected: 0 };
  });
}

// ═══════════════════════════════════════════════════════════════════
// CRM write-back
// ═══════════════════════════════════════════════════════════════════

const writeBackSchema = z.object({
  integrationId: z.string().min(1),
  businessCaseId: z.string().min(1),
  externalOpportunityId: z.string().optional(),
  urlBase: z.string().optional(),
});
export type WriteBackArgs = z.infer<typeof writeBackSchema>;

/**
 * Assemble a `BusinessCaseWriteBack` from the case + its summary and append it to `MockCrmWriteBack`
 * (the observable write-back record). Returns the SyncRun and the exact payload written.
 */
export async function writeBackBusinessCase(
  ctx: AuthContext,
  args: WriteBackArgs,
  deps: SyncDeps = {},
): Promise<{ syncRun: SyncRunRow; payload: BusinessCaseWriteBack }> {
  const parsed = writeBackSchema.safeParse(args);
  if (!parsed.success) throw new ValidationError("invalid write-back args", parsed.error.flatten());
  const a = parsed.data;

  const rt = getRuntime();
  const integration = await rt.repo.findById<IntegrationRow>("Integration", ctx.workspaceId, a.integrationId);
  if (!integration) throw new NotFoundError("Integration", a.integrationId);
  if (!can(ctx, "admin", { type: "Integration", id: a.integrationId })) throw new ForbiddenError("admin", "Integration");

  const bc = await rt.repo.findById<BusinessCaseRow>("BusinessCase", ctx.workspaceId, a.businessCaseId);
  if (!bc) throw new NotFoundError("BusinessCase", a.businessCaseId);

  // Resolve the external opportunity id (from the linked opportunity, or an explicit override).
  let externalOpportunityId = a.externalOpportunityId;
  if (!externalOpportunityId && bc.opportunityId) {
    const opp = await rt.repo.findById<OpportunityRow>("Opportunity", ctx.workspaceId, bc.opportunityId);
    externalOpportunityId = opp?.crmExternalId ?? undefined;
  }
  if (!externalOpportunityId) throw new ValidationError("no external opportunity id (case has no linked CRM opportunity)");

  const summary = await rt.repo.findFirst<SummaryRow>("BusinessCaseSummary", ctx.workspaceId, { businessCaseId: bc.id });
  const annualBenefit = summary?.annualBenefitMinor ?? 0;
  const annualInvestment = summary?.annualInvestmentMinor ?? 0;
  const roiMultiple =
    summary?.roi != null ? Math.round(summary.roi * 10) / 10 : annualInvestment > 0 ? Math.round((annualBenefit / annualInvestment) * 10) / 10 : 0;

  const payload: BusinessCaseWriteBack = {
    externalOpportunityId,
    businessCaseId: bc.id,
    name: bc.name,
    annualBenefit,
    annualInvestment,
    roiMultiple,
    paybackMonths: summary?.paybackMonths ?? null,
    levelOfDetail: (bc.levelOfDetail as "LOW" | "MEDIUM" | "HIGH") ?? "LOW",
    externalCollaboratorCount: summary?.externalCollaborators ?? 0,
    visitCount: summary?.numberOfVisits ?? 0,
    valueRealizedToDate: summary?.valueRealizedToDateMinor ?? null,
    status: summary?.status ?? "open",
    url: `${a.urlBase ?? "/cases"}/${bc.id}`,
    currency: bc.currency,
  };

  const connector = deps.crm ?? (await loadCrmConnector(integration.connectorId));

  const syncRun = await withSyncRun(
    ctx,
    { connectorId: integration.connectorId, kind: "crm_writeback", cursorBefore: null },
    async () => {
      const res = await connector.writeBack(payload);
      await rt.repo.create("MockCrmWriteBack", ctx.workspaceId, {
        id: rt.idGen.next(),
        externalOpportunityId,
        payloadJson: { ...payload, externalRecordId: res.externalRecordId },
      });
      return { rowsRead: 1, rowsApplied: 1, rowsRejected: 0 };
    },
  );

  return { syncRun, payload };
}

// ═══════════════════════════════════════════════════════════════════
// Warehouse ingest
// ═══════════════════════════════════════════════════════════════════

const ingestSchema = z.object({
  integrationId: z.string().min(1),
  scenarioId: z.string().min(1),
});
export type WarehouseIngestArgs = z.infer<typeof ingestSchema>;

/**
 * Read the warehouse source view and write mapped rows as `Measurement(source='warehouse')`.
 * Rejects (counted, with reasons): wrong-type (non-FLOAT64), unmapped metric, non-monotonic cursor.
 */
export async function runWarehouseIngest(ctx: AuthContext, args: WarehouseIngestArgs, deps: SyncDeps = {}): Promise<SyncRunRow> {
  const parsed = ingestSchema.safeParse(args);
  if (!parsed.success) throw new ValidationError("invalid ingest args", parsed.error.flatten());
  const a = parsed.data;

  const rt = getRuntime();
  const integration = await rt.repo.findById<IntegrationRow>("Integration", ctx.workspaceId, a.integrationId);
  if (!integration) throw new NotFoundError("Integration", a.integrationId);
  if (!can(ctx, "admin", { type: "Integration", id: a.integrationId })) throw new ForbiddenError("admin", "Integration");
  await rt.repo.findByIdOrThrow("Scenario", ctx.workspaceId, a.scenarioId);

  const source = await rt.repo.findFirst<WarehouseSourceRow>("WarehouseSource", ctx.workspaceId, { connectorId: integration.connectorId });
  const cursorBefore = source?.cursor ?? null;

  const mappings = await rt.repo.findMany<MappingRow>("WarehouseMetricMapping", ctx.workspaceId, { scenarioId: a.scenarioId });
  const metricToInput = new Map(mappings.map((m) => [m.metricId, m.calcInputId]));

  const connector = deps.warehouse ?? (await loadWarehouseConnector(integration.connectorId));

  const run = await withSyncRun(ctx, { connectorId: integration.connectorId, kind: "warehouse_ingest", cursorBefore }, async () => {
    const { rows, nextCursor } = await connector.readMetrics(cursorBefore);
    let rowsApplied = 0;
    const rejects: RejectDetail[] = [];
    // Track the highest APPLIED cursor per (account, metric) to enforce strict monotonicity.
    const appliedCursor = new Map<string, string>();

    for (const row of rows) {
      const key = `${row.account}::${row.metricId}`;
      if (!row.valueValid) {
        rejects.push({ reason: "wrong_type", metricId: row.metricId, account: row.account, cursor: row.cursor });
        continue;
      }
      const calcInputId = metricToInput.get(row.metricId);
      if (!calcInputId) {
        rejects.push({ reason: "unmapped_metric", metricId: row.metricId, account: row.account, cursor: row.cursor });
        continue;
      }
      const lastCursor = appliedCursor.get(key);
      if (lastCursor !== undefined && row.cursor <= lastCursor) {
        rejects.push({ reason: "non_monotonic_cursor", metricId: row.metricId, account: row.account, cursor: row.cursor });
        continue;
      }
      await recordMeasurement(ctx, { calcInputId, month: row.period, value: row.value, source: "warehouse" });
      appliedCursor.set(key, row.cursor);
      rowsApplied++;
    }

    // Advance the source cursor.
    if (source) await rt.repo.updateById("WarehouseSource", ctx.workspaceId, source.id, { cursor: nextCursor });

    return { rowsRead: rows.length, rowsApplied, rowsRejected: rejects.length, cursorAfter: nextCursor, rejects };
  });

  return run;
}

// ═══════════════════════════════════════════════════════════════════
// BYOM registration (admin-only, SSRF-validated, calls disabled by default)
// ═══════════════════════════════════════════════════════════════════

const byomSchema = z.object({
  url: z.string().min(1),
  protoVersion: z.string().optional(),
  authKind: z.string().optional(),
  secretPlaintext: z.string().optional(),
});
export type RegisterByomArgs = z.infer<typeof byomSchema>;

interface ByomServerRow {
  id: string;
  url: string;
  protoVersion: string;
  authKind: string;
  secretId: string | null;
  createdBy: string;
  enabled: boolean;
}

export interface RegisterByomDeps {
  ssrf?: Partial<SafeFetchDeps>;
}

/**
 * Register a Bring-Your-Own-MCP server. Admin-only; the URL passes the full SSRF guard
 * (`validateOutboundUrl`) before storage; an optional secret is written write-only via
 * `secretService`; external calls remain DISABLED (`enabled=false`) until an admin turns them on.
 * Denied authz and SSRF blocks are both audited.
 */
export async function registerByom(ctx: AuthContext, args: RegisterByomArgs, deps: RegisterByomDeps = {}): Promise<ByomServerRow> {
  const parsed = byomSchema.safeParse(args);
  if (!parsed.success) throw new ValidationError("invalid BYOM args", parsed.error.flatten());
  const a = parsed.data;

  const rt = getRuntime();

  // 1. Admin gate (audit the denial explicitly).
  if (!can(ctx, "admin", null)) {
    await auditByom(ctx, "byom.added", "denied", "forbidden", null).catch(() => undefined);
    throw new ForbiddenError("admin", "ByomServer");
  }

  // 2. SSRF pre-flight — validate the URL through the same guard used for outbound calls.
  try {
    await validateOutboundUrl(a.url, deps.ssrf);
  } catch (err) {
    const reason = err instanceof SsrfBlockedError ? err.reason : "invalid_url";
    await auditByom(ctx, "ssrf.blocked", "denied", reason, null).catch(() => undefined);
    throw err;
  }

  // 3. Optional secret → write-only via secretService, anchored on a byom Integration.
  let secretAnchorId: string | null = null;
  if (a.secretPlaintext) {
    const anchor = await createIntegration(ctx, { kind: "byom", connectorId: "byom", configJson: { url: a.url } });
    await setSecret(ctx, { integrationId: anchor.id, plaintext: a.secretPlaintext });
    secretAnchorId = anchor.id;
  }

  // 4. Persist the ByomServer (disabled by default) with audit + domain event.
  const id = rt.idGen.next();
  const events: DomainEventInput[] = [{ type: "byom.added", entityType: "ByomServer", entityId: id, payload: { url: a.url, enabled: false } }];
  return rt.repo.transaction(async (tx) => {
    const row = await tx.create<ByomServerRow>("ByomServer", ctx.workspaceId, {
      id,
      url: a.url,
      protoVersion: a.protoVersion ?? "2024-11-05",
      authKind: a.authKind ?? "none",
      secretId: secretAnchorId,
      createdBy: ctx.principal.id,
      enabled: false,
    });
    for (const ev of events) {
      await tx.create("DomainEvent", ctx.workspaceId, {
        id: rt.idGen.next(),
        type: ev.type,
        entityType: ev.entityType,
        entityId: ev.entityId,
        payloadJson: ev.payload,
        dispatched: false,
      });
    }
    await rt.audit.write(
      tx,
      {
        workspaceId: ctx.workspaceId,
        actorType: ctx.principal.type,
        actorId: ctx.principal.id,
        onBehalfOf: ctx.principal.onBehalfOf ?? null,
        action: "byom.added",
        objectType: "ByomServer",
        objectId: id,
        outcome: "success",
        surface: ctx.via,
        scopesUsed: ctx.scopes.join(" ") || null,
        afterRef: `ByomServer:${id}`,
      },
      { clock: rt.clock, idGen: rt.idGen },
    );
    return row;
  });
}

async function auditByom(ctx: AuthContext, action: string, outcome: string, reasonCode: string, objectId: string | null): Promise<void> {
  const rt = getRuntime();
  await rt.audit.write(
    rt.repo,
    {
      workspaceId: ctx.workspaceId,
      actorType: ctx.principal.type,
      actorId: ctx.principal.id,
      onBehalfOf: ctx.principal.onBehalfOf ?? null,
      action,
      objectType: "ByomServer",
      objectId,
      outcome,
      reasonCode,
      surface: ctx.via,
      scopesUsed: ctx.scopes.join(" ") || null,
    },
    { clock: rt.clock, idGen: rt.idGen },
  );
}

// ═══════════════════════════════════════════════════════════════════
// Reads (for the settings UI)
// ═══════════════════════════════════════════════════════════════════

export async function listIntegrations(ctx: AuthContext): Promise<IntegrationRow[]> {
  if (!can(ctx, "view")) throw new ForbiddenError("view", "Integration");
  return getRuntime().repo.findMany<IntegrationRow>("Integration", ctx.workspaceId, {}, { orderBy: { id: "asc" } });
}

export async function listSyncRuns(ctx: AuthContext, limit = 50): Promise<SyncRunRow[]> {
  if (!can(ctx, "view")) throw new ForbiddenError("view", "SyncRun");
  return getRuntime().repo.findMany<SyncRunRow>("SyncRun", ctx.workspaceId, {}, { orderBy: { startedAt: "desc" }, take: limit });
}

export async function listByomServers(ctx: AuthContext): Promise<ByomServerRow[]> {
  if (!can(ctx, "view")) throw new ForbiddenError("view", "ByomServer");
  return getRuntime().repo.findMany<ByomServerRow>("ByomServer", ctx.workspaceId, {}, { orderBy: { id: "asc" } });
}

/** Parse the reject details packed into a SyncRun's errorMessage (interim detailsJson adapter). */
export function parseSyncRunRejects(run: SyncRunRow): RejectDetail[] {
  if (!run.errorMessage) return [];
  try {
    const parsed = JSON.parse(run.errorMessage) as { rejects?: RejectDetail[] };
    return parsed.rejects ?? [];
  } catch {
    return [];
  }
}
