import { formatMoney } from "@/lib/money";
import { Badge, Card } from "@/components/ui";
import { FormulaTrail } from "./FormulaTrail";
import type { CardView, InputView } from "./types";

const categoryTone: Record<string, "accent" | "success" | "warning" | "neutral"> = {
  cost: "accent",
  revenue: "success",
  risk: "warning",
};

function fmtInputValue(inp: InputView, currency: string): string {
  if (inp.value == null) return "—";
  if (inp.type === "Currency") return formatMoney(Math.round(inp.value), currency);
  if (inp.type === "Percentage") return `${inp.value}%`;
  const unit = inp.unit ? ` ${inp.unit}` : "";
  return `${inp.value}${unit}`;
}

export interface UseCaseCardViewProps {
  card: CardView;
  currency: string;
  /** External surfaces hide the input breakdown + provenance, showing only the value story. */
  external?: boolean;
}

/**
 * A single use-case card on the canvas: the snapshot's inputs, its subtotals/totals (each with a
 * hover FormulaTrail), and the card's annual benefit. Rendered from stored ASTs already computed
 * by CA4 in the view model — no client math. In external mode the input rows are suppressed and
 * only the totals (the value story) remain.
 */
export function UseCaseCardView({ card, currency, external }: UseCaseCardViewProps) {
  return (
    <Card
      title={
        <span style={{ display: "inline-flex", alignItems: "center", gap: "var(--ov-space-2)" }}>
          {card.name}
          <Badge tone={categoryTone[card.valueCategory] ?? "neutral"}>{card.valueCategory}</Badge>
        </span>
      }
      actions={
        <span style={{ fontSize: "var(--ov-text-lg)", fontWeight: 700, color: "var(--ov-accent-600)" }}>
          {card.benefitMinor == null ? "—" : formatMoney(card.benefitMinor, currency)}
        </span>
      }
    >
      {card.error && (
        <div role="alert" style={{ color: "var(--ov-danger)", fontSize: "var(--ov-text-sm)", marginBottom: "var(--ov-space-3)" }}>
          Formula could not be evaluated: {card.error}
        </div>
      )}

      {!external && card.inputs.length > 0 && (
        <div style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: "var(--ov-space-1) var(--ov-space-4)", marginBottom: "var(--ov-space-4)" }}>
          {card.inputs.map((inp) => (
            <div key={inp.refName} style={{ display: "contents" }}>
              <span style={{ fontSize: "var(--ov-text-sm)", color: "var(--ov-text-muted)" }}>
                {inp.displayName}
                {inp.fromGlobal && (
                  <span title="Shared global input" style={{ marginLeft: 4, color: "var(--ov-accent-600)" }} aria-label="from global input">
                    ◆
                  </span>
                )}
                {inp.assumption && (
                  <span title={inp.source ?? "Assumption"} style={{ marginLeft: 4, color: "var(--ov-warning)" }} aria-label="assumption">
                    ⚑
                  </span>
                )}
              </span>
              <span style={{ fontSize: "var(--ov-text-sm)", fontWeight: 600, textAlign: "right" }}>
                {fmtInputValue(inp, currency)}
              </span>
            </div>
          ))}
        </div>
      )}

      <div style={{ display: "flex", flexDirection: "column", gap: "var(--ov-space-1)" }}>
        {!external &&
          card.subtotals.map((s) => (
            <div key={s.refName} style={{ display: "flex", justifyContent: "space-between", fontSize: "var(--ov-text-sm)", color: "var(--ov-text-muted)" }}>
              <FormulaTrail trail={s.plain} label={s.name}>
                {s.name}
              </FormulaTrail>
              <span>{s.value == null ? "—" : s.value.toLocaleString()}</span>
            </div>
          ))}
        {card.totals.map((t) => (
          <div key={t.refName} style={{ display: "flex", justifyContent: "space-between", fontWeight: 600 }}>
            <FormulaTrail trail={t.plain} label={t.name}>
              {t.name}
            </FormulaTrail>
            <span>{t.value == null ? "—" : formatMoney(Math.round(t.value), currency)}</span>
          </div>
        ))}
      </div>
    </Card>
  );
}
