/**
 * Mock warehouse connectors (CA10, spec 6 §4.5). `MockSnowflakeConnector` + `MockBigQueryConnector`
 * read rows shaped exactly as the observed row contract and expose them through `readMetrics(cursor)`
 * honoring `cursor > input`. No network — a CSV fixture (or in-memory rows in tests) backs them.
 *
 * FLOAT64 enforcement (observed ME09 — NUMERIC rejected): a source value that does not parse as a
 * finite float sets `valueValid=false` on the emitted row; `integrationService` rejects those as
 * wrong-type. The connector does NOT drop them — the ingest counts every read row.
 *
 * Cursor semantics: `cursor` is a monotonic TIMESTAMP string; string comparison suffices for the
 * ISO-8601 form the contract uses. `readMetrics` returns rows in FILE ORDER (not re-sorted) so the
 * ingest can enforce per-(account, metric) monotonicity and surface non-monotonic rows as rejects.
 */

import { parseCsv } from "../csv";
import type { ConnectionStatus, WarehouseConnector, WarehouseMetricRow } from "../types";

/** Raw row as it appears in the source view / CSV (all strings before validation). */
export interface RawWarehouseRow {
  account: string;
  metricId: string;
  value: string;
  measuredAt: string;
  cursor: string;
  period: string;
}

const FLOAT_RE = /^-?(?:\d+\.\d+|\d+\.|\.\d+|\d+)(?:[eE][+-]?\d+)?$/;

/** Parse a source value as FLOAT64. Requires a decimal point or exponent is NOT enforced — the
 *  contract wants a numeric float; anything non-numeric (e.g. "N/A", "12x") is rejected. */
function parseFloat64(raw: string): { value: number; valid: boolean } {
  const s = raw.trim();
  if (!FLOAT_RE.test(s)) return { value: NaN, valid: false };
  const n = Number(s);
  return Number.isFinite(n) ? { value: n, valid: true } : { value: NaN, valid: false };
}

function toContractRow(raw: RawWarehouseRow): WarehouseMetricRow {
  const parsed = parseFloat64(raw.value);
  return {
    account: raw.account,
    metricId: raw.metricId,
    value: parsed.value,
    valueValid: parsed.valid,
    measuredAt: raw.measuredAt,
    cursor: raw.cursor,
    period: raw.period,
  };
}

abstract class BaseMockWarehouseConnector implements WarehouseConnector {
  abstract readonly id: string;
  constructor(private readonly rows: RawWarehouseRow[]) {}

  async testConnection(): Promise<ConnectionStatus> {
    return { ok: true, detail: `mock ${this.id} (fixture-backed)` };
  }

  async readMetrics(cursor: string | null): Promise<{ rows: WarehouseMetricRow[]; nextCursor: string | null }> {
    // Filter to rows strictly after the input cursor (string TIMESTAMP compare), keep file order.
    const after = this.rows.filter((r) => cursor === null || r.cursor > cursor);
    const rows = after.map(toContractRow);
    // Advance to the max cursor seen in this batch (or keep the old cursor if empty).
    let nextCursor = cursor;
    for (const r of after) if (nextCursor === null || r.cursor > nextCursor) nextCursor = r.cursor;
    return { rows, nextCursor };
  }
}

export class MockSnowflakeConnector extends BaseMockWarehouseConnector {
  readonly id = "snowflake";
}

export class MockBigQueryConnector extends BaseMockWarehouseConnector {
  readonly id = "bigquery";
}

/** Parse a warehouse fixture CSV into raw rows honoring the column contract. */
export function parseWarehouseCsv(text: string): RawWarehouseRow[] {
  return parseCsv(text).map((r) => ({
    account: r.account ?? "",
    metricId: r.metricId ?? "",
    value: r.value ?? "",
    measuredAt: r.measuredAt ?? "",
    cursor: r.cursor ?? "",
    period: r.period ?? "",
  }));
}
