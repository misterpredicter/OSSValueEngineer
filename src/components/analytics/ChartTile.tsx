"use client";

/**
 * ChartTile (CA8) — renders one recharts chart from a dataset + tile config. Supports line / area /
 * bar / grouped-bar / stacked-bar / pie. All series are mapped through `plotValue` (money ÷100,
 * percent ×100) so axes read in human units; tooltips reuse `formatValue`. Charts fill their
 * container via `ResponsiveContainer`, so they reflow with the tile grid.
 */

import { useMemo, type ComponentProps } from "react";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  LineChart,
  Line,
  AreaChart,
  Area,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from "recharts";
import type { TileConfig } from "./viewConfig";
import { AXIS_COLOR, GRID_COLOR, formatValue, plotValue, seriesColor } from "./palette";

type Row = Record<string, unknown>;

function categoryLabel(row: Row, key: string): string {
  const v = row[key];
  if (v == null || v === "") return "—";
  return String(v);
}

/** Shape rows into `{ category, <seriesKey>: number }` records for a cartesian chart. */
function toCartesianData(config: TileConfig, rows: Row[]) {
  return rows.map((row) => {
    const datum: Record<string, string | number> = { category: categoryLabel(row, config.categoryKey) };
    for (const s of config.series) {
      datum[s.key] = plotValue(row[s.key] as number | null, s);
    }
    return datum;
  });
}

const AXIS_PROPS = { stroke: AXIS_COLOR, fontSize: 12, tickLine: false } as const;

export function ChartTile({ config, rows, height = 260 }: { config: TileConfig; rows: Row[]; height?: number }) {
  const data = useMemo(() => toCartesianData(config, rows), [config, rows]);
  const pieData = useMemo(() => {
    if (config.kind !== "pie") return [];
    const s = config.series[0]!;
    return rows.map((row) => ({ name: categoryLabel(row, config.categoryKey), value: plotValue(row[s.key] as number | null, s) }));
  }, [config, rows]);

  if (rows.length === 0) {
    return (
      <div style={{ display: "flex", alignItems: "center", justifyContent: "center", height, color: "var(--ov-text-muted)", fontSize: "var(--ov-text-sm)" }}>
        No data yet
      </div>
    );
  }

  const tooltipFormatter = (value: number | string, name: number | string): [string, string] => {
    const meta = config.series.find((s) => s.label === name || s.key === name);
    const num = typeof value === "number" ? value : Number(value);
    // data is plotted in display units (money ÷100, percent ×100); re-derive raw for formatValue.
    const raw = meta?.money ? num * 100 : meta?.percent ? num / 100 : num;
    return [formatValue(raw, meta ?? {}), String(name)];
  };
  const tooltip = <Tooltip formatter={tooltipFormatter as ComponentProps<typeof Tooltip>["formatter"]} />;

  const inner = () => {
    switch (config.kind) {
      case "line":
        return (
          <LineChart data={data}>
            <CartesianGrid stroke={GRID_COLOR} vertical={false} />
            <XAxis dataKey="category" {...AXIS_PROPS} />
            <YAxis {...AXIS_PROPS} />
            {tooltip}
            <Legend />
            {config.series.map((s, i) => (
              <Line key={s.key} type="monotone" dataKey={s.key} name={s.label} stroke={seriesColor(i)} strokeWidth={2} dot={false} />
            ))}
          </LineChart>
        );
      case "area":
        return (
          <AreaChart data={data}>
            <CartesianGrid stroke={GRID_COLOR} vertical={false} />
            <XAxis dataKey="category" {...AXIS_PROPS} />
            <YAxis {...AXIS_PROPS} />
            {tooltip}
            <Legend />
            {config.series.map((s, i) => (
              <Area key={s.key} type="monotone" dataKey={s.key} name={s.label} stroke={seriesColor(i)} fill={seriesColor(i)} fillOpacity={0.2} strokeWidth={2} />
            ))}
          </AreaChart>
        );
      case "pie":
        return (
          <PieChart>
            {tooltip}
            <Legend />
            <Pie data={pieData} dataKey="value" nameKey="name" cx="50%" cy="50%" outerRadius={90} label>
              {pieData.map((_, i) => (
                <Cell key={i} fill={seriesColor(i)} />
              ))}
            </Pie>
          </PieChart>
        );
      default: {
        // bar / grouped-bar / stacked-bar
        const stackId = config.kind === "stacked-bar" ? "stack" : undefined;
        return (
          <BarChart data={data}>
            <CartesianGrid stroke={GRID_COLOR} vertical={false} />
            <XAxis dataKey="category" {...AXIS_PROPS} />
            <YAxis {...AXIS_PROPS} />
            {tooltip}
            <Legend />
            {config.series.map((s, i) => (
              <Bar key={s.key} dataKey={s.key} name={s.label} fill={seriesColor(i)} stackId={stackId} radius={[3, 3, 0, 0]} />
            ))}
          </BarChart>
        );
      }
    }
  };

  return (
    <ResponsiveContainer width="100%" height={height}>
      {inner()}
    </ResponsiveContainer>
  );
}
