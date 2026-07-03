"use client";

/**
 * GlobalInputsManager (CA6) — lists workspace GlobalInputs and, for the selected one, shows the
 * "used by N use cases" impact preview. GlobalInputs are the one by-reference exception to
 * snapshot isolation, so editing one propagates to every use case (and live card) listed here —
 * this panel is the blast-radius the author sees before changing a benchmark.
 */

import { useState } from "react";
import { Badge, Card, Table } from "@/components/ui";
import type { GlobalInputView } from "./types";

export interface GlobalInputsManagerProps {
  globals: GlobalInputView[];
}

function formatValue(g: GlobalInputView): string {
  if (g.type === "Currency" && g.valueMinor != null) return `$${(g.valueMinor / 100).toFixed(2)}`;
  if (g.valueNumber != null) return String(g.valueNumber);
  return "—";
}

export function GlobalInputsManager({ globals }: GlobalInputsManagerProps) {
  const [selectedId, setSelectedId] = useState<string | null>(globals[0]?.id ?? null);
  const selected = globals.find((g) => g.id === selectedId) ?? null;

  return (
    <div style={{ display: "grid", gap: "var(--ov-space-4)", gridTemplateColumns: "minmax(0, 1.4fr) minmax(0, 1fr)" }}>
      <Card title="Global inputs">
        <Table
          columns={[
            { key: "name", header: "Name", cell: (g: GlobalInputView) => g.name },
            { key: "type", header: "Type", cell: (g: GlobalInputView) => g.type },
            { key: "value", header: "Value", cell: (g: GlobalInputView) => formatValue(g) },
            {
              key: "impact",
              header: "Used by",
              cell: (g: GlobalInputView) => <Badge tone={g.impact.count > 0 ? "accent" : "neutral"}>{g.impact.count} use cases</Badge>,
            },
          ]}
          rows={globals}
          rowKey={(g) => g.id}
          empty="No global inputs yet."
        />
        <div style={{ marginTop: "var(--ov-space-2)", display: "flex", gap: "var(--ov-space-2)", flexWrap: "wrap" }}>
          {globals.map((g) => (
            <button
              key={g.id}
              type="button"
              aria-pressed={g.id === selectedId}
              onClick={() => setSelectedId(g.id)}
              style={{
                cursor: "pointer",
                borderRadius: "var(--ov-radius-md)",
                border: `1px solid ${g.id === selectedId ? "var(--ov-accent)" : "var(--ov-border)"}`,
                background: "var(--ov-surface)",
                padding: "4px 10px",
                fontSize: "var(--ov-text-sm)",
              }}
            >
              {g.name}
            </button>
          ))}
        </div>
      </Card>

      <Card title="Impact preview">
        {selected ? (
          <div data-testid="impact-preview" style={{ display: "grid", gap: "var(--ov-space-2)" }}>
            <div style={{ fontSize: "var(--ov-text-sm)" }}>
              Editing <strong>{selected.name}</strong> propagates to:
            </div>
            <div>
              <Badge tone="accent">{selected.impact.count} use cases</Badge>{" "}
              {selected.impact.cardCount > 0 && <Badge tone="warning">{selected.impact.cardCount} live cards</Badge>}
            </div>
            {selected.impact.useCases.length > 0 ? (
              <ul style={{ margin: 0, paddingLeft: "1.1rem", fontSize: "var(--ov-text-sm)" }}>
                {selected.impact.useCases.map((uc) => (
                  <li key={uc.id}>{uc.name}</li>
                ))}
              </ul>
            ) : (
              <p style={{ color: "var(--ov-text-muted)", fontSize: "var(--ov-text-sm)", margin: 0 }}>Not referenced by any use case yet.</p>
            )}
          </div>
        ) : (
          <p style={{ color: "var(--ov-text-muted)" }}>Select a global input to preview its impact.</p>
        )}
      </Card>
    </div>
  );
}
