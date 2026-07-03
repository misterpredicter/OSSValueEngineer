/** Analytics component barrel (CA8). Consumers import from "@/components/analytics". */
export { AnalyticsView } from "./AnalyticsView";
export type { AnalyticsDataset } from "./AnalyticsView";
export { Tile } from "./Tile";
export { TileGrid, tileGridStyle, tileItemStyle, TILE_MIN_WIDTH } from "./TileGrid";
export { ChartTile } from "./ChartTile";
export { TableTile } from "./TableTile";
export { DEFAULT_ANALYTICS_VIEW } from "./viewConfig";
export type { ViewConfig, TileConfig, TileSeries, TileKind, TileSource } from "./viewConfig";
export { SERIES_COLORS, seriesColor, formatValue, plotValue } from "./palette";
