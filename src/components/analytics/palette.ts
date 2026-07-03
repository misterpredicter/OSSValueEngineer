/**
 * Chart palette + value formatting (CA8) — PURE, no React. A small categorical palette harmonized
 * with the app's teal accent, chosen for adequate contrast against the light surface and distinct
 * hue separation. Series colors cycle through it deterministically by index so the same series
 * always gets the same color across tiles.
 */

/** Categorical series colors (teal → blue → amber → purple → coral → green). */
export const SERIES_COLORS = [
  "#159c8a", // accent teal
  "#3b6fb0", // blue
  "#b7791f", // amber
  "#7a5195", // purple
  "#c0563a", // coral
  "#1e874b", // green
  "#5b6472", // slate
] as const;

export function seriesColor(index: number): string {
  return SERIES_COLORS[index % SERIES_COLORS.length]!;
}

/** Layout tokens (kept off the frozen UI barrel; local to analytics). */
export const AXIS_COLOR = "#6b7385";
export const GRID_COLOR = "#e6e8ee";

/**
 * Format a plotted value for a tooltip/axis given its series meta. Money is minor units → major
 * units with grouping; percent is a ratio → whole percent; plain numbers get up to 2 decimals.
 */
export function formatValue(
  value: number | null | undefined,
  meta: { money?: boolean; percent?: boolean } = {},
): string {
  if (value == null || Number.isNaN(value)) return "—";
  if (meta.money) {
    return (value / 100).toLocaleString(undefined, { style: "currency", currency: "USD", maximumFractionDigits: 0 });
  }
  if (meta.percent) return `${Math.round(value * 100)}%`;
  return value.toLocaleString(undefined, { maximumFractionDigits: 2 });
}

/** Convert a raw row value into the number a chart axis should plot (money ÷100, percent ×100). */
export function plotValue(
  value: number | null | undefined,
  meta: { money?: boolean; percent?: boolean } = {},
): number {
  if (value == null || Number.isNaN(value)) return 0;
  if (meta.money) return value / 100;
  if (meta.percent) return value * 100;
  return value;
}
