/**
 * Analytics View + Tile configuration (CA8) — PURE DATA, no React, no server imports. A "View" is
 * a named, ordered set of "Tiles"; each Tile declares a chart kind, a data source, and how to map
 * that source's rows into series. The renderer (`AnalyticsView`) is data-driven off this config,
 * and CA12's seed persists `DEFAULT_ANALYTICS_VIEW` as the workspace default view so analytics is
 * non-empty offline.
 *
 * Keeping this a plain module (importable by both the seed and the client bundle) is deliberate:
 * the default view is defined once, as code, and referenced everywhere.
 */

/** Chart kinds the tile renderer supports. */
export type TileKind = "line" | "area" | "bar" | "grouped-bar" | "stacked-bar" | "pie" | "table";

/** The three read-model datasets a tile can bind to (see analyticsService). */
export type TileSource = "summaries" | "pipeline" | "useCases";

/** How money-minor fields are rendered: divide by 100 to major units for display. */
export interface TileSeries {
  /** Field on the source row to plot. */
  key: string;
  /** Human label for the legend/axis. */
  label: string;
  /** True when the field is integer minor units (rendered ÷100). */
  money?: boolean;
  /** True when the field is a ratio to render as a percentage (×100). */
  percent?: boolean;
}

export interface TileConfig {
  id: string;
  title: string;
  kind: TileKind;
  source: TileSource;
  /** Row field used as the category / x-axis / table key. */
  categoryKey: string;
  categoryLabel: string;
  /** One or more plotted series. Pie/first-series-wins for single-value charts. */
  series: TileSeries[];
  /** Grid span in a 12-column layout (defaults to 6 = half width). */
  span?: number;
}

export interface ViewConfig {
  id: string;
  name: string;
  description?: string;
  tiles: TileConfig[];
}

/**
 * The seeded default view: portfolio benefit by account, pipeline value by stage, win-rate by use
 * case, realized-vs-promised by account, and a sortable portfolio table. Every tile binds to a
 * read-model dataset so it renders from whatever `BusinessCaseSummary` rows exist.
 */
export const DEFAULT_ANALYTICS_VIEW: ViewConfig = {
  id: "view-default-portfolio",
  name: "Portfolio Overview",
  description: "Projected and realized value across the book of business.",
  tiles: [
    {
      id: "tile-portfolio-benefit",
      title: "Annual benefit by account",
      kind: "bar",
      source: "summaries",
      categoryKey: "accountName",
      categoryLabel: "Account",
      series: [{ key: "annualBenefitMinor", label: "Annual benefit", money: true }],
      span: 6,
    },
    {
      id: "tile-pipeline-value",
      title: "Pipeline value by stage",
      kind: "bar",
      source: "pipeline",
      categoryKey: "stage",
      categoryLabel: "Stage",
      series: [{ key: "totalAnnualBenefitMinor", label: "Annual benefit", money: true }],
      span: 6,
    },
    {
      id: "tile-winrate-usecase",
      title: "Win rate by use case",
      kind: "grouped-bar",
      source: "useCases",
      categoryKey: "name",
      categoryLabel: "Use case",
      series: [{ key: "winRate", label: "Win rate", percent: true }],
      span: 6,
    },
    {
      id: "tile-realized-vs-promised",
      title: "Realized vs. promised",
      kind: "grouped-bar",
      source: "summaries",
      categoryKey: "accountName",
      categoryLabel: "Account",
      series: [
        { key: "annualBenefitMinor", label: "Promised", money: true },
        { key: "valueRealizedToDateMinor", label: "Realized", money: true },
      ],
      span: 6,
    },
    {
      id: "tile-benefit-mix",
      title: "Benefit mix by use case",
      kind: "pie",
      source: "useCases",
      categoryKey: "name",
      categoryLabel: "Use case",
      series: [{ key: "totalAnnualBenefitMinor", label: "Annual benefit", money: true }],
      span: 6,
    },
    {
      id: "tile-portfolio-table",
      title: "Business cases",
      kind: "table",
      source: "summaries",
      categoryKey: "accountName",
      categoryLabel: "Account",
      series: [
        { key: "annualBenefitMinor", label: "Annual benefit", money: true },
        { key: "annualInvestmentMinor", label: "Investment", money: true },
        { key: "roi", label: "ROI" },
        { key: "paybackMonths", label: "Payback (mo)" },
        { key: "valueRealizedToDateMinor", label: "Realized", money: true },
      ],
      span: 12,
    },
  ],
};
