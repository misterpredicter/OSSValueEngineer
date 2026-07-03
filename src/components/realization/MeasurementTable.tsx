"use client";

/**
 * MeasurementTable (CA7) — tracked metrics (rows) × elapsed months (columns). Cells are inline-
 * editable; a month with no measurement shows the CARRY-FORWARD value (the most recent prior
 * measurement) in muted italic so the gap-fill behaviour is legible. Each metric shows its source
 * badge (manual / csv / warehouse). A CSV import box accepts `calcInputId,month,value` rows.
 *
 * Carry-forward is computed client-side here purely for DISPLAY; the authoritative realized figure
 * is always the server roll-up (`valueSummaryService`), never recomputed in the browser.
 */

import { useMemo, useState, useTransition } from "react";
import { Badge, Button, type BadgeTone } from "@/components/ui";
import { compareMonth } from "@/lib/dates";
import { recordMeasurementAction, importCsvAction } from "@/app/(internal)/cases/[id]/realization/actions";

export interface MetricMeasurement {
  month: string;
  value: number;
  source: string;
}
export interface MeasurementMetric {
  calcInputId: string;
  displayName: string;
  cardName: string;
  measurements: MetricMeasurement[];
}
export interface MeasurementTableProps {
  caseId: string;
  scenarioId: string;
  months: string[];
  metrics: MeasurementMetric[];
}

const SOURCE_TONE: Record<string, BadgeTone> = {
  manual: "neutral",
  csv: "accent",
  warehouse: "success",
  customer_reported: "warning",
};

interface Cell {
  value: number | null;
  carried: boolean;
  source: string | null;
}

/** Resolve each month to its own value or the carried-forward one (display only). */
function carryForward(months: string[], ms: MetricMeasurement[]): Cell[] {
  const sorted = [...ms].sort((a, b) => compareMonth(a.month, b.month));
  return months.map((month) => {
    const exact = sorted.find((m) => m.month === month);
    if (exact) return { value: exact.value, carried: false, source: exact.source };
    let prior: MetricMeasurement | null = null;
    for (const m of sorted) {
      if (compareMonth(m.month, month) < 0) prior = m;
      else break;
    }
    return prior ? { value: prior.value, carried: true, source: prior.source } : { value: null, carried: false, source: null };
  });
}

export function MeasurementTable({ caseId, scenarioId, months, metrics }: MeasurementTableProps) {
  const [isPending, start] = useTransition();
  const [editing, setEditing] = useState<{ calcInputId: string; month: string } | null>(null);
  const [draft, setDraft] = useState("");
  const [csv, setCsv] = useState("");
  const [msg, setMsg] = useState<string | null>(null);

  const grids = useMemo(
    () => metrics.map((m) => ({ metric: m, cells: carryForward(months, m.measurements) })),
    [metrics, months],
  );

  function commit(calcInputId: string, month: string) {
    const value = Number(draft);
    setEditing(null);
    if (!Number.isFinite(value)) return;
    start(async () => {
      const res = await recordMeasurementAction({ caseId, scenarioId, calcInputId, month, value });
      setMsg(res.ok ? null : res.error);
    });
  }

  function runImport() {
    if (!csv.trim()) return;
    start(async () => {
      const res = await importCsvAction({ caseId, scenarioId, csv });
      if (res.ok) {
        setMsg(`Imported ${res.applied} measurement(s).`);
        setCsv("");
      } else {
        setMsg(res.error);
      }
    });
  }

  if (metrics.length === 0) {
    return <p style={{ color: "var(--ov-neutral-600)", fontSize: "var(--ov-text-sm)" }}>No tracked metrics yet — convert a card to start measuring actuals.</p>;
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "var(--ov-space-4)" }}>
      <div style={{ overflowX: "auto", width: "100%" }}>
        <table style={{ borderCollapse: "collapse", fontSize: "var(--ov-text-sm)", minWidth: "100%" }}>
          <thead>
            <tr>
              <th style={{ ...th, position: "sticky", left: 0, background: "var(--ov-surface)", textAlign: "left" }}>Metric</th>
              {months.map((m) => (
                <th key={m} style={{ ...th, textAlign: "right" }}>
                  {m}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {grids.map(({ metric, cells }) => (
              <tr key={metric.calcInputId}>
                <td style={{ ...td, position: "sticky", left: 0, background: "var(--ov-surface)", whiteSpace: "nowrap" }}>
                  <div style={{ fontWeight: 600 }}>{metric.displayName}</div>
                  <div style={{ color: "var(--ov-neutral-600)", fontSize: "var(--ov-text-xs)" }}>{metric.cardName}</div>
                </td>
                {months.map((month, i) => {
                  const cell = cells[i]!;
                  const isEditing = editing?.calcInputId === metric.calcInputId && editing?.month === month;
                  return (
                    <td key={month} style={{ ...td, textAlign: "right", cursor: "pointer" }} onClick={() => {
                      setEditing({ calcInputId: metric.calcInputId, month });
                      setDraft(cell.carried || cell.value === null ? "" : String(cell.value));
                    }}>
                      {isEditing ? (
                        <input
                          autoFocus
                          value={draft}
                          onChange={(e) => setDraft(e.target.value)}
                          onBlur={() => commit(metric.calcInputId, month)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") commit(metric.calcInputId, month);
                            if (e.key === "Escape") setEditing(null);
                          }}
                          style={{ width: 64, textAlign: "right", font: "inherit" }}
                          aria-label={`${metric.displayName} ${month}`}
                        />
                      ) : cell.value === null ? (
                        <span style={{ color: "var(--ov-neutral-400)" }}>—</span>
                      ) : (
                        <span style={{ color: cell.carried ? "var(--ov-neutral-500)" : "var(--ov-text)", fontStyle: cell.carried ? "italic" : "normal" }}>
                          {cell.value}
                          {cell.source && !cell.carried ? (
                            <Badge tone={SOURCE_TONE[cell.source] ?? "neutral"} style={{ marginLeft: 6 }}>
                              {cell.source}
                            </Badge>
                          ) : null}
                        </span>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <details>
        <summary style={{ cursor: "pointer", fontWeight: 600, fontSize: "var(--ov-text-sm)" }}>Import CSV</summary>
        <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 8 }}>
          <textarea
            value={csv}
            onChange={(e) => setCsv(e.target.value)}
            placeholder={"calcInputId,month,value\n<id>,2026-01,8"}
            rows={4}
            style={{ font: "var(--ov-font-mono, monospace)", fontSize: "var(--ov-text-xs)", padding: 8, borderRadius: "var(--ov-radius-md)", border: "1px solid var(--ov-border)" }}
            aria-label="CSV measurements"
          />
          <div>
            <Button variant="secondary" size="sm" onClick={runImport} disabled={isPending || !csv.trim()}>
              Import measurements
            </Button>
          </div>
        </div>
      </details>

      {msg && (
        <div role="status" style={{ fontSize: "var(--ov-text-sm)", color: "var(--ov-neutral-700)" }}>
          {msg}
        </div>
      )}
    </div>
  );
}

const th: React.CSSProperties = { padding: "var(--ov-space-2) var(--ov-space-3)", borderBottom: "1px solid var(--ov-border)", fontWeight: 600, whiteSpace: "nowrap" };
const td: React.CSSProperties = { padding: "var(--ov-space-2) var(--ov-space-3)", borderBottom: "1px solid var(--ov-border)" };
