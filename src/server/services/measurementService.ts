/**
 * measurementService — record monthly actuals against an ImprovementMetric CalcInput. Upsert
 * keyed by (calcInputId, month); month is validated `YYYY-MM`. Carry-forward (a measurement at
 * 2026-01 applying to 02..12 until overridden) is READ-side logic owned by CA4/CA7; this
 * service only persists the sparse points.
 */

import { z } from "zod";
import { runMutation } from "./kernel";
import { can, type AuthContext } from "../auth/types";
import { ForbiddenError } from "./errors";
import { getRuntime } from "./runtime";
import { isMonthKey } from "@/lib/dates";
import { toMinor } from "@/lib/money";
import type { TenantRepo } from "../db/tenantRepo";

/** The tracked-metric fields the normalizer needs off a CalcInput. */
interface MeasuredInputRow {
  type: string;
  unit: string | null;
}

/**
 * Normalize a measured actual to the SAME unit the estimated/projection spine reads. Currency
 * improvement metrics store their frozen baseline in minor units, so a Currency actual entered in
 * major units (e.g. $5,000) must be converted to minor units (500000) at write time — otherwise
 * realized comes out 100x wrong against the minor-unit baseline (review finding B2). Non-currency
 * drivers (Number/Percentage/Duration) are raw numbers on both sides and pass through untouched.
 */
async function normalizeMeasuredValue(
  tx: TenantRepo,
  workspaceId: string,
  calcInputId: string,
  value: number,
): Promise<number> {
  const input = await tx.findByIdOrThrow<MeasuredInputRow>("CalcInput", workspaceId, calcInputId);
  return input.type === "Currency" ? toMinor(value, input.unit ?? "USD") : value;
}

const recordSchema = z.object({
  calcInputId: z.string().min(1),
  month: z.string().refine(isMonthKey, "month must be YYYY-MM"),
  value: z.number().finite(),
  source: z.enum(["manual", "csv", "warehouse", "customer_reported"]).optional(),
});
export type RecordMeasurementArgs = z.infer<typeof recordSchema>;

export interface MeasurementRow {
  id: string;
  workspaceId: string;
  calcInputId: string;
  month: string;
  value: number;
  source: string;
}

export async function recordMeasurement(ctx: AuthContext, args: RecordMeasurementArgs) {
  return runMutation<RecordMeasurementArgs, MeasurementRow>({
    ctx,
    permission: "edit",
    action: "measurement.record",
    auditObjectType: "Measurement",
    schema: recordSchema,
    rawArgs: args,
    object: { type: "CalcInput", id: args.calcInputId },
    mutate: async (tx, a, rt) => {
      // prove the CalcInput belongs to the caller's workspace (else 404) and normalize the actual
      // to the metric's stored unit (Currency → minor units) so it matches the frozen baseline.
      const value = await normalizeMeasuredValue(tx, ctx.workspaceId, a.calcInputId, a.value);

      const existing = await tx.findFirstChild<MeasurementRow>("Measurement", {
        calcInputId: a.calcInputId,
        month: a.month,
      });

      let row: MeasurementRow;
      if (existing) {
        row = await tx.updateChild<MeasurementRow>("Measurement", { id: existing.id }, {
          value,
          source: a.source ?? "manual",
        });
      } else {
        row = await tx.create<MeasurementRow>("Measurement", ctx.workspaceId, {
          id: rt.idGen.next(),
          calcInputId: a.calcInputId,
          month: a.month,
          value,
          source: a.source ?? "manual",
        });
      }

      return {
        result: row,
        objectId: row.id,
        events: [{ type: "measurement.recorded", entityType: "Measurement", entityId: row.id, payload: { calcInputId: a.calcInputId, month: a.month } }],
      };
    },
  }) as Promise<MeasurementRow>;
}

/** Read: measurements for a CalcInput, month-ascending. */
export async function listMeasurements(ctx: AuthContext, calcInputId: string): Promise<MeasurementRow[]> {
  if (!can(ctx, "view")) throw new ForbiddenError("view", "Measurement");
  const rt = getRuntime();
  await rt.repo.findByIdOrThrow("CalcInput", ctx.workspaceId, calcInputId);
  return rt.repo.findMany<MeasurementRow>("Measurement", ctx.workspaceId, { calcInputId }, { orderBy: { month: "asc" } });
}

// ── CSV bulk import (CA7) ────────────────────────────────────────────
const bulkRowSchema = z.object({
  calcInputId: z.string().min(1),
  month: z.string().refine(isMonthKey, "month must be YYYY-MM"),
  value: z.number().finite(),
});
const bulkSchema = z.object({
  rows: z.array(bulkRowSchema).min(1),
  source: z.enum(["manual", "csv", "warehouse", "customer_reported"]).optional(),
});
export type RecordMeasurementsBulkArgs = z.infer<typeof bulkSchema>;

export interface BulkImportResult {
  applied: number;
  rows: MeasurementRow[];
}

/**
 * Import many measurements in ONE transaction (the MeasurementTable CSV import path). Each row is
 * upserted by (calcInputId, month); every referenced CalcInput is proven to belong to the caller's
 * workspace (cross-tenant id → 404). One `measurement.recorded` DomainEvent is emitted per distinct
 * scenario-bearing input so the value-summary handler recomputes exactly once per affected calc.
 */
export async function recordMeasurementsBulk(ctx: AuthContext, args: RecordMeasurementsBulkArgs) {
  return runMutation<RecordMeasurementsBulkArgs, BulkImportResult>({
    ctx,
    permission: "edit",
    action: "measurement.import",
    auditObjectType: "Measurement",
    schema: bulkSchema,
    rawArgs: args,
    object: { type: "Scenario", id: "*" },
    mutate: async (tx, a, rt) => {
      const rows: MeasurementRow[] = [];
      const touchedInputs = new Set<string>();
      for (const r of a.rows) {
        // proves tenancy (404) and normalizes Currency actuals to minor units, as the single path
        const value = await normalizeMeasuredValue(tx, ctx.workspaceId, r.calcInputId, r.value);
        touchedInputs.add(r.calcInputId);
        const existing = await tx.findFirstChild<MeasurementRow>("Measurement", { calcInputId: r.calcInputId, month: r.month });
        if (existing) {
          rows.push(await tx.updateChild<MeasurementRow>("Measurement", { id: existing.id }, { value, source: a.source ?? "csv" }));
        } else {
          rows.push(
            await tx.create<MeasurementRow>("Measurement", ctx.workspaceId, {
              id: rt.idGen.next(),
              calcInputId: r.calcInputId,
              month: r.month,
              value,
              source: a.source ?? "csv",
            }),
          );
        }
      }
      return {
        result: { applied: rows.length, rows },
        objectId: rows[0]?.id,
        events: [...touchedInputs].map((calcInputId) => ({
          type: "measurement.recorded",
          entityType: "Measurement",
          entityId: calcInputId,
          payload: { calcInputId, bulk: true },
        })),
      };
    },
  }) as Promise<BulkImportResult>;
}

/**
 * Parse a CSV body of `calcInputId,month,value` (header row optional) into bulk-import rows.
 * Pure + deterministic — no IO. Throws on a malformed line so the UI can surface the row number.
 */
export function parseMeasurementCsv(csv: string): { calcInputId: string; month: string; value: number }[] {
  const lines = csv.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.length > 0);
  const out: { calcInputId: string; month: string; value: number }[] = [];
  for (let i = 0; i < lines.length; i++) {
    const cols = lines[i]!.split(",").map((c) => c.trim());
    if (i === 0 && cols[2]?.toLowerCase() === "value") continue; // skip header
    if (cols.length < 3) throw new Error(`CSV line ${i + 1}: expected calcInputId,month,value`);
    const value = Number(cols[2]);
    if (!Number.isFinite(value)) throw new Error(`CSV line ${i + 1}: value "${cols[2]}" is not a number`);
    out.push({ calcInputId: cols[0]!, month: cols[1]!, value });
  }
  return out;
}
