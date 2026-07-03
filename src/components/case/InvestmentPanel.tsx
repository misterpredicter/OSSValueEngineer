import { formatMoney } from "@/lib/money";
import { Badge } from "@/components/ui";
import type { FeeView } from "./types";

export interface InvestmentPanelProps {
  fees: readonly FeeView[];
  currency: string;
  contractLengthMonths: number;
}

/**
 * InvestmentPanel — fee rows × contract years. Recurring vs one-time fees are tagged; the year
 * columns come from the widest fee's `yearValuesMinor`. Read-only render of the stored
 * investment; editing lands via the service layer (a later increment) but the presentation +
 * per-year totals are here now. INTERNAL only — omitted from the external present shell.
 */
export function InvestmentPanel({ fees, currency, contractLengthMonths }: InvestmentPanelProps) {
  const years = Math.max(1, ...fees.map((f) => f.yearValuesMinor.length));
  const yearCols = Array.from({ length: years }, (_, i) => i);

  const colTotal = (yearIdx: number): number =>
    fees.reduce((sum, f) => sum + (f.yearValuesMinor[yearIdx] ?? 0), 0);
  const grandTotal = yearCols.reduce((sum, y) => sum + colTotal(y), 0);

  if (fees.length === 0) {
    return <p style={{ color: "var(--ov-text-muted)", fontSize: "var(--ov-text-sm)" }}>No investment fees set.</p>;
  }

  return (
    <div style={{ overflowX: "auto", width: "100%" }}>
      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "var(--ov-text-sm)" }}>
        <caption className="ov-visually-hidden">
          Investment fees by contract year ({contractLengthMonths}-month term).
        </caption>
        <thead>
          <tr>
            <th scope="col" style={cell}>
              Fee
            </th>
            <th scope="col" style={cell}>
              Type
            </th>
            {yearCols.map((y) => (
              <th key={y} scope="col" style={{ ...cell, textAlign: "right" }}>
                Year {y + 1}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {fees.map((f, i) => (
            <tr key={`${f.name}-${i}`}>
              <th scope="row" style={{ ...cell, textAlign: "left", fontWeight: 500 }}>
                {f.name}
              </th>
              <td style={cell}>
                <Badge tone={f.feeType === "recurring" ? "accent" : "neutral"}>
                  {f.feeType === "recurring" ? "Recurring" : "One-time"}
                </Badge>
              </td>
              {yearCols.map((y) => (
                <td key={y} style={{ ...cell, textAlign: "right" }}>
                  {f.yearValuesMinor[y] != null ? formatMoney(f.yearValuesMinor[y]!, currency) : "—"}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row" colSpan={2} style={{ ...cell, textAlign: "left", fontWeight: 700 }}>
              Total ({formatMoney(grandTotal, currency)})
            </th>
            {yearCols.map((y) => (
              <td key={y} style={{ ...cell, textAlign: "right", fontWeight: 700 }}>
                {formatMoney(colTotal(y), currency)}
              </td>
            ))}
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

const cell: React.CSSProperties = {
  padding: "var(--ov-space-2) var(--ov-space-3)",
  borderBottom: "1px solid var(--ov-neutral-100)",
  whiteSpace: "nowrap",
};
