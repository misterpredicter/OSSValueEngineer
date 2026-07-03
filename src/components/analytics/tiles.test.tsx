// @vitest-environment jsdom
/**
 * CA8 component tests — tile grid responsive reflow + sortable table tile + pure helpers.
 * Charts (recharts) need real layout dimensions and are exercised at the config/helper level
 * here; the grid reflow is CSS-only and asserted off the emitted styles + a DOM snapshot.
 */

import { describe, expect, it } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { afterEach } from "vitest";
import { TileGrid, tileGridStyle, tileItemStyle, TILE_MIN_WIDTH } from "./TileGrid";
import { TableTile } from "./TableTile";
import { formatValue, plotValue } from "./palette";
import type { TileConfig } from "./viewConfig";

afterEach(() => cleanup());

describe("responsive tile grid", () => {
  it("uses an auto-fit minmax track that collapses to one column on narrow viewports", () => {
    const style = tileGridStyle();
    expect(style.display).toBe("grid");
    expect(style.gridTemplateColumns).toBe(`repeat(auto-fit, minmax(${TILE_MIN_WIDTH}px, 1fr))`);
  });

  it("spans full-width tiles across the row and lets normal tiles auto-fit", () => {
    expect(tileItemStyle(12)).toEqual({ gridColumn: "1 / -1" });
    expect(tileItemStyle(6)).toEqual({});
  });

  it("reflow snapshot: the grid container renders its tiles in a single responsive track", () => {
    const { container } = render(
      <TileGrid>
        <div style={tileItemStyle(6)}>A</div>
        <div style={tileItemStyle(12)}>B (full width)</div>
      </TileGrid>,
    );
    const grid = container.querySelector('[data-testid="analytics-tile-grid"]') as HTMLElement;
    expect(grid.style.gridTemplateColumns).toContain("auto-fit");
    expect(grid).toMatchSnapshot();
  });
});

describe("value formatting", () => {
  it("renders money minor units as major currency and ratios as percent", () => {
    expect(formatValue(42_000_000, { money: true })).toContain("420,000");
    expect(formatValue(0.75, { percent: true })).toBe("75%");
    expect(formatValue(null)).toBe("—");
    expect(plotValue(42_000_000, { money: true })).toBe(420_000);
    expect(plotValue(0.5, { percent: true })).toBe(50);
  });
});

const tableConfig: TileConfig = {
  id: "t",
  title: "Business cases",
  kind: "table",
  source: "summaries",
  categoryKey: "accountName",
  categoryLabel: "Account",
  series: [
    { key: "annualBenefitMinor", label: "Annual benefit", money: true },
    { key: "roi", label: "ROI" },
  ],
};

describe("sortable table tile", () => {
  const rows = [
    { accountName: "Acme", annualBenefitMinor: 10_000_00, roi: 5 },
    { accountName: "Globex", annualBenefitMinor: 30_000_00, roi: 3 },
    { accountName: "Initech", annualBenefitMinor: 20_000_00, roi: 9 },
  ];

  it("renders one row per record and defaults to descending on the first metric", () => {
    render(<TableTile config={tableConfig} rows={rows} />);
    const bodyRows = screen.getAllByRole("row").slice(1); // drop header row
    expect(bodyRows).toHaveLength(3);
    // default sort: annualBenefitMinor desc → Globex(30) first
    expect(bodyRows[0]!.textContent).toContain("Globex");
  });

  it("toggles sort direction and column on header click", () => {
    render(<TableTile config={tableConfig} rows={rows} />);
    // sort by ROI (click its header) → desc → Initech(9) first
    fireEvent.click(screen.getByRole("button", { name: /ROI/ }));
    let bodyRows = screen.getAllByRole("row").slice(1);
    expect(bodyRows[0]!.textContent).toContain("Initech");
    // click again → asc → Globex(3) first
    fireEvent.click(screen.getByRole("button", { name: /ROI/ }));
    bodyRows = screen.getAllByRole("row").slice(1);
    expect(bodyRows[0]!.textContent).toContain("Globex");
  });

  it("shows an empty affordance when there are no rows", () => {
    render(<TableTile config={tableConfig} rows={[]} />);
    expect(screen.getByText(/no data yet/i)).toBeTruthy();
  });
});
