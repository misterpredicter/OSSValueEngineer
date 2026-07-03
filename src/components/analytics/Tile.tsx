"use client";

/**
 * Tile (CA8) — the card chrome around one visualization: title, an Expand affordance (opens the
 * tile in a modal at full size), and the tile body. Rendering of the actual chart/table is passed
 * in as `children` so the same chrome wraps every tile kind.
 */

import type { ReactNode } from "react";
import { Card, Button } from "@/components/ui";

export function Tile({
  title,
  onExpand,
  children,
}: {
  title: string;
  onExpand?: () => void;
  children: ReactNode;
}) {
  return (
    <div role="listitem" style={{ height: "100%" }}>
      <Card
        title={title}
        actions={
          onExpand ? (
            <Button variant="ghost" size="sm" onClick={onExpand} aria-label={`Expand ${title}`}>
              Expand
            </Button>
          ) : undefined
        }
        style={{ height: "100%", display: "flex", flexDirection: "column" }}
      >
        {children}
      </Card>
    </div>
  );
}
