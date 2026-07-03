"use client";

/**
 * AnalyticsView (CA8) — the data-driven renderer for a View: it walks the view's tiles, binds each
 * to its dataset (summaries / pipeline / useCases), and renders the matching chart or table inside
 * a Tile. An Expand action opens any tile full-size in a modal. A Tile Library drawer offers the
 * (deferred) "Create custom tile" affordance as a coming-soon stub — the NL text-to-SQL agent is
 * not shipped in the MVP.
 *
 * Every tile binds to a read model, so the view renders from whatever `BusinessCaseSummary` rows
 * exist — non-empty offline once the seed has run.
 */

import { useMemo, useState } from "react";
import { Modal, Button, Badge } from "@/components/ui";
import type { ViewConfig, TileConfig } from "./viewConfig";
import { TileGrid, tileItemStyle } from "./TileGrid";
import { Tile } from "./Tile";
import { ChartTile } from "./ChartTile";
import { TableTile } from "./TableTile";

type Row = Record<string, unknown>;

export interface AnalyticsDataset {
  summaries: Row[];
  pipeline: Row[];
  useCases: Row[];
}

function rowsFor(dataset: AnalyticsDataset, tile: TileConfig): Row[] {
  return dataset[tile.source] ?? [];
}

function renderBody(tile: TileConfig, rows: Row[], height?: number) {
  if (tile.kind === "table") return <TableTile config={tile} rows={rows} />;
  return <ChartTile config={tile} rows={rows} height={height} />;
}

export function AnalyticsView({ view, dataset }: { view: ViewConfig; dataset: AnalyticsDataset }) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [libraryOpen, setLibraryOpen] = useState(false);

  const expanded = useMemo(() => view.tiles.find((t) => t.id === expandedId) ?? null, [view.tiles, expandedId]);

  return (
    <section aria-label={view.name}>
      <header style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: "var(--ov-space-4)", marginBottom: "var(--ov-space-4)", flexWrap: "wrap" }}>
        <div>
          <h1 style={{ margin: 0, fontSize: "var(--ov-text-xl)" }}>{view.name}</h1>
          {view.description && <p style={{ margin: "var(--ov-space-1) 0 0", color: "var(--ov-text-muted)", fontSize: "var(--ov-text-sm)" }}>{view.description}</p>}
        </div>
        <Button variant="secondary" size="sm" onClick={() => setLibraryOpen(true)}>
          Tile library
        </Button>
      </header>

      <TileGrid>
        {view.tiles.map((tile) => (
          <div key={tile.id} style={tileItemStyle(tile.span)}>
            <Tile title={tile.title} onExpand={() => setExpandedId(tile.id)}>
              {renderBody(tile, rowsFor(dataset, tile))}
            </Tile>
          </div>
        ))}
      </TileGrid>

      {expanded && (
        <Modal open onClose={() => setExpandedId(null)} title={expanded.title}>
          <div style={{ minWidth: "min(720px, 80vw)" }}>{renderBody(expanded, rowsFor(dataset, expanded), 420)}</div>
        </Modal>
      )}

      {libraryOpen && (
        <Modal
          open
          onClose={() => setLibraryOpen(false)}
          title="Tile library"
          footer={<Button variant="secondary" onClick={() => setLibraryOpen(false)}>Close</Button>}
        >
          <p style={{ marginTop: 0, color: "var(--ov-text-muted)", fontSize: "var(--ov-text-sm)" }}>
            Add tiles from a catalog of prebuilt visualizations, or describe a custom metric in plain
            language.
          </p>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "var(--ov-space-3)", border: "1px dashed var(--ov-border)", borderRadius: "var(--ov-radius-md)", padding: "var(--ov-space-4)" }}>
            <div>
              <div style={{ fontWeight: 600 }}>Create custom tile</div>
              <div style={{ color: "var(--ov-text-muted)", fontSize: "var(--ov-text-sm)" }}>
                Ask a question of your data in natural language.
              </div>
            </div>
            <Badge tone="neutral">Coming soon</Badge>
          </div>
          <Button variant="ghost" size="sm" disabled aria-disabled style={{ marginTop: "var(--ov-space-3)" }}>
            Describe a custom tile
          </Button>
        </Modal>
      )}
    </section>
  );
}
