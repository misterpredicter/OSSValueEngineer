import { formatMoney } from "@/lib/money";
import { Badge } from "@/components/ui";
import type { DealContextView } from "./types";

export interface DealContextRailProps {
  dealContext: DealContextView;
  currency: string;
  lifecycle: string;
}

const LIFECYCLE_LABEL: Record<string, string> = {
  draft: "Draft",
  editing: "Editing",
  saved: "Saved",
  shared: "Shared",
  closed_won: "Closed won",
  realization_active: "Realization",
  renewal: "Renewal",
  closed_lost: "Closed lost",
  archived: "Archived",
};

/**
 * The deal-context rail (Spec 5 right-rail Context tab, condensed): account, opportunity, stage,
 * amount, and the case lifecycle. Read-only projection of the case's linked CRM context. Internal
 * only. A standalone case (no opportunity) shows a gentle "no linked opportunity" note.
 */
export function DealContextRail({ dealContext, currency, lifecycle }: DealContextRailProps) {
  const hasDeal = dealContext.accountName || dealContext.opportunityName;
  return (
    <aside
      aria-label="Deal context"
      style={{
        border: "1px solid var(--ov-border)",
        borderRadius: "var(--ov-radius-lg)",
        background: "var(--ov-surface)",
        padding: "var(--ov-space-4)",
        display: "grid",
        gap: "var(--ov-space-3)",
        alignContent: "start",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <strong style={{ fontSize: "var(--ov-text-sm)" }}>Deal context</strong>
        <Badge tone="neutral">{LIFECYCLE_LABEL[lifecycle] ?? lifecycle}</Badge>
      </div>
      {hasDeal ? (
        <dl style={{ margin: 0, display: "grid", gap: "var(--ov-space-2)" }}>
          <Row label="Account" value={dealContext.accountName} />
          <Row label="Industry" value={dealContext.industry} />
          <Row label="Opportunity" value={dealContext.opportunityName} />
          <Row label="Stage" value={dealContext.stage} />
          <Row
            label="Amount"
            value={dealContext.opportunityAmountMinor != null ? formatMoney(dealContext.opportunityAmountMinor, currency) : null}
          />
        </dl>
      ) : (
        <p style={{ fontSize: "var(--ov-text-sm)", color: "var(--ov-text-muted)", margin: 0 }}>
          No linked opportunity. This is a standalone business case.
        </p>
      )}
    </aside>
  );
}

function Row({ label, value }: { label: string; value: string | null }) {
  if (!value) return null;
  return (
    <div style={{ display: "grid", gridTemplateColumns: "84px 1fr", gap: "var(--ov-space-2)", fontSize: "var(--ov-text-sm)" }}>
      <dt style={{ color: "var(--ov-text-muted)" }}>{label}</dt>
      <dd style={{ margin: 0, fontWeight: 500 }}>{value}</dd>
    </div>
  );
}
