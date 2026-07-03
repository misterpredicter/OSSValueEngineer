"use client";

/**
 * TableTile (CA8) — a sortable table tile. Columns come from the tile's `series` (plus the
 * category column); clicking a header toggles ascending/descending on that column. Money and
 * percent cells are formatted via `formatValue`. Sorting is stable and client-only.
 */

import { useMemo, useState } from "react";
import type { TileConfig, TileSeries } from "./viewConfig";
import { formatValue } from "./palette";

type Row = Record<string, unknown>;

interface Column {
  key: string;
  label: string;
  meta: TileSeries | { category: true };
  numeric: boolean;
}

function buildColumns(config: TileConfig): Column[] {
  const category: Column = {
    key: config.categoryKey,
    label: config.categoryLabel,
    meta: { category: true },
    numeric: false,
  };
  const seriesCols: Column[] = config.series.map((s) => ({ key: s.key, label: s.label, meta: s, numeric: true }));
  return [category, ...seriesCols];
}

function cellText(row: Row, col: Column): string {
  const v = row[col.key];
  if (col.numeric) return formatValue(v as number | null, col.meta as TileSeries);
  return v == null || v === "" ? "—" : String(v);
}

export function TableTile({ config, rows }: { config: TileConfig; rows: Row[] }) {
  const columns = useMemo(() => buildColumns(config), [config]);
  const [sortKey, setSortKey] = useState<string>(config.series[0]?.key ?? config.categoryKey);
  const [dir, setDir] = useState<"asc" | "desc">("desc");

  const sorted = useMemo(() => {
    const copy = [...rows];
    copy.sort((a, b) => {
      const av = a[sortKey];
      const bv = b[sortKey];
      let cmp: number;
      if (typeof av === "number" && typeof bv === "number") cmp = av - bv;
      else cmp = String(av ?? "").localeCompare(String(bv ?? ""));
      return dir === "asc" ? cmp : -cmp;
    });
    return copy;
  }, [rows, sortKey, dir]);

  const toggle = (key: string) => {
    if (key === sortKey) setDir((d) => (d === "asc" ? "desc" : "asc"));
    else {
      setSortKey(key);
      setDir("desc");
    }
  };

  if (rows.length === 0) {
    return <div style={{ color: "var(--ov-text-muted)", fontSize: "var(--ov-text-sm)", padding: "var(--ov-space-3)" }}>No data yet</div>;
  }

  return (
    <div style={{ overflowX: "auto", width: "100%" }}>
      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "var(--ov-text-sm)" }}>
        <thead>
          <tr>
            {columns.map((col) => {
              const active = col.key === sortKey;
              return (
                <th
                  key={col.key}
                  scope="col"
                  aria-sort={active ? (dir === "asc" ? "ascending" : "descending") : "none"}
                  style={{ textAlign: col.numeric ? "right" : "left", padding: "var(--ov-space-2) var(--ov-space-3)", borderBottom: "1px solid var(--ov-border)", whiteSpace: "nowrap" }}
                >
                  <button
                    type="button"
                    onClick={() => toggle(col.key)}
                    style={{
                      appearance: "none",
                      background: "transparent",
                      border: "none",
                      cursor: "pointer",
                      font: "inherit",
                      fontWeight: 600,
                      color: active ? "var(--ov-accent-700)" : "var(--ov-text)",
                      padding: 0,
                    }}
                  >
                    {col.label}
                    {active ? (dir === "asc" ? " ▲" : " ▼") : ""}
                  </button>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {sorted.map((row, i) => (
            <tr key={i}>
              {columns.map((col) => (
                <td
                  key={col.key}
                  style={{ textAlign: col.numeric ? "right" : "left", padding: "var(--ov-space-2) var(--ov-space-3)", borderBottom: "1px solid var(--ov-neutral-100)", fontVariantNumeric: "tabular-nums" }}
                >
                  {cellText(row, col)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
