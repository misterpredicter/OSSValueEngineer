"use client";

/**
 * Responsive tile grid (CA8). CSS-only reflow via `auto-fit` + `minmax`: tiles pack into as many
 * columns as fit, and collapse to a SINGLE column once the viewport is narrower than one tile's
 * minimum width (mobile). Full-width tiles (e.g. the portfolio table) opt into `1 / -1`. No JS
 * layout math, so the reflow is deterministic and testable off the returned styles.
 */

import type { CSSProperties, ReactNode } from "react";

/** Minimum tile width before the grid drops a column. Below ~640px this yields one column. */
export const TILE_MIN_WIDTH = 320;

export function tileGridStyle(): CSSProperties {
  return {
    display: "grid",
    gridTemplateColumns: `repeat(auto-fit, minmax(${TILE_MIN_WIDTH}px, 1fr))`,
    gap: "var(--ov-space-4)",
    alignItems: "stretch",
    width: "100%",
  };
}

/** A span-12 tile fills the row; anything else takes one auto-fit column. */
export function tileItemStyle(span = 6): CSSProperties {
  return span >= 12 ? { gridColumn: "1 / -1" } : {};
}

export function TileGrid({ children }: { children: ReactNode }) {
  return (
    <div style={tileGridStyle()} data-testid="analytics-tile-grid" role="list">
      {children}
    </div>
  );
}
