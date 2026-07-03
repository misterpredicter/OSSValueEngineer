"use client";

import { formatMoney } from "@/lib/money";
import type { ScenarioView } from "./types";

export interface ScenarioCompareTableProps {
  scenarios: readonly ScenarioView[];
  activeId: string;
  currency: string;
  /**
   * Cell click handler. The table doubles as a router (Spec 5 U7): clicking a cell switches to
   * that scenario AND (for a use-case cell) asks the canvas to scroll to that card. The parent
   * owns both effects so this component stays presentational + deterministic.
   */
  onSelect: (scenarioId: string, cardId?: string) => void;
}

interface RowSpec {
  key: string;
  label: string;
  kind: "card" | "summary";
  /** For a card row: scenarioId → card benefit + cardId. For summary: value per scenario. */
  render: (s: ScenarioView) => { text: string; cardId?: string };
}

function fmtRoi(roi: number | null): string {
  return roi == null ? "—" : `${roi.toFixed(1)}×`;
}

/**
 * ScenarioCompareTable — rows are use cases + summary rows (benefit / ROI / payback), columns are
 * scenarios. Every cell is a button; clicking it navigates. Card rows are aligned across
 * scenarios by card name (a card missing from a scenario shows "—"). Wrapped in an
 * `overflow-x:auto` container so the page body never scrolls horizontally.
 */
export function ScenarioCompareTable({ scenarios, activeId, currency, onSelect }: ScenarioCompareTableProps) {
  // Union of card names, ordered by the active (else first) scenario's order.
  const anchor = scenarios.find((s) => s.id === activeId) ?? scenarios[0];
  const nameOrder: string[] = [];
  const seen = new Set<string>();
  for (const s of anchor ? [anchor, ...scenarios] : scenarios) {
    for (const c of s.cards) {
      if (!seen.has(c.name)) {
        seen.add(c.name);
        nameOrder.push(c.name);
      }
    }
  }

  const cardRows: RowSpec[] = nameOrder.map((name) => ({
    key: `card:${name}`,
    label: name,
    kind: "card",
    render: (s) => {
      const c = s.cards.find((x) => x.name === name);
      return { text: c && c.benefitMinor != null ? formatMoney(c.benefitMinor, currency) : "—", cardId: c?.id };
    },
  }));

  const summaryRows: RowSpec[] = [
    {
      key: "sum:benefit",
      label: "Total annual benefit",
      kind: "summary",
      render: (s) => ({ text: formatMoney(s.valuation.annualBenefitMinor, currency) }),
    },
    { key: "sum:roi", label: "ROI", kind: "summary", render: (s) => ({ text: fmtRoi(s.valuation.roiMultiple) }) },
    {
      key: "sum:payback",
      label: "Payback",
      kind: "summary",
      render: (s) => ({ text: s.valuation.paybackMonths == null ? "—" : `${s.valuation.paybackMonths} mo` }),
    },
  ];

  const rows = [...cardRows, ...summaryRows];

  return (
    <div style={{ overflowX: "auto", width: "100%" }}>
      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "var(--ov-text-sm)" }}>
        <caption className="ov-visually-hidden">
          Scenario comparison. Rows are use cases and summary metrics; columns are scenarios. Select a cell to open
          that scenario.
        </caption>
        <thead>
          <tr>
            <th scope="col" style={thStyle}>
              Use case
            </th>
            {scenarios.map((s) => (
              <th
                key={s.id}
                scope="col"
                aria-current={s.id === activeId ? "true" : undefined}
                style={{ ...thStyle, textAlign: "right", color: s.id === activeId ? "var(--ov-accent-700)" : "var(--ov-text-muted)" }}
              >
                {s.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.key}>
              <th
                scope="row"
                style={{
                  ...tdStyle,
                  textAlign: "left",
                  fontWeight: row.kind === "summary" ? 700 : 500,
                  color: row.kind === "summary" ? "var(--ov-text)" : "var(--ov-text-muted)",
                }}
              >
                {row.label}
              </th>
              {scenarios.map((s) => {
                const cell = row.render(s);
                const active = s.id === activeId;
                return (
                  <td key={s.id} style={{ ...tdStyle, textAlign: "right", padding: 0 }}>
                    <button
                      type="button"
                      data-scenario-id={s.id}
                      data-card-id={cell.cardId}
                      aria-label={`${row.label}, ${s.name}: ${cell.text}. Open ${s.name}.`}
                      onClick={() => onSelect(s.id, row.kind === "card" ? cell.cardId : undefined)}
                      style={{
                        width: "100%",
                        appearance: "none",
                        background: active ? "var(--ov-accent-100)" : "transparent",
                        border: "none",
                        padding: "var(--ov-space-2) var(--ov-space-3)",
                        textAlign: "right",
                        font: "inherit",
                        fontWeight: row.kind === "summary" ? 700 : 500,
                        color: "inherit",
                        cursor: "pointer",
                      }}
                    >
                      {cell.text}
                    </button>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const thStyle: React.CSSProperties = {
  textAlign: "left",
  padding: "var(--ov-space-2) var(--ov-space-3)",
  borderBottom: "1px solid var(--ov-border)",
  fontWeight: 600,
  whiteSpace: "nowrap",
};
const tdStyle: React.CSSProperties = {
  padding: "var(--ov-space-2) var(--ov-space-3)",
  borderBottom: "1px solid var(--ov-neutral-100)",
  whiteSpace: "nowrap",
};
