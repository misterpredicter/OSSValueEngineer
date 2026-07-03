"use client";

/**
 * ApprovalCard (Spec 4 §6.3, §14) — renders one staged ProposedChange: a human summary, a
 * before→after diff, provenance chips, assumption flags (⚑), and guardrail warnings (⚠), with
 * Approve / Reject actions. Consumes the frozen CA5 UI primitives; it is purely presentational —
 * approval/rejection is a non-bypassable server call (agentService), never a client-side mutation.
 */

import { Card, Badge, Button } from "@/components/ui";

export interface ProvenanceChip {
  path: string;
  value: number | string;
  source: string;
  sourceRef: string;
  assumption: boolean;
  confidence: number;
}

export interface ApprovalCardData {
  id: string;
  kind: string;
  targetRef: string;
  diffSummary: { before: Record<string, unknown> | null; after: Record<string, unknown> | null };
  provenance: ProvenanceChip[];
  warnings: string[];
  status: string;
}

export interface ApprovalCardProps {
  change: ApprovalCardData;
  onApprove?: (id: string) => void;
  onReject?: (id: string) => void;
  busy?: boolean;
}

function DiffRow({ label, before, after }: { label: string; before: unknown; after: unknown }) {
  return (
    <div style={{ display: "flex", gap: "var(--ov-space-2)", fontSize: "var(--ov-text-sm)", alignItems: "baseline" }}>
      <span style={{ minWidth: 96, color: "var(--ov-neutral-600)" }}>{label}</span>
      <span style={{ textDecoration: "line-through", color: "var(--ov-neutral-500)" }}>{String(before ?? "—")}</span>
      <span aria-hidden>→</span>
      <span style={{ fontWeight: 600 }}>{String(after ?? "—")}</span>
    </div>
  );
}

export function ApprovalCard({ change, onApprove, onReject, busy }: ApprovalCardProps) {
  const { before, after } = change.diffSummary;
  const keys = Array.from(new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})]));
  const decided = change.status !== "pending";

  return (
    <Card
      title={<span>Proposed change · {change.kind}</span>}
      style={{ marginTop: "var(--ov-space-3)" }}
      actions={
        change.warnings.length > 0 ? <Badge tone="warning">⚠ guardrail</Badge> : <Badge tone="accent">needs approval</Badge>
      }
    >
      <div style={{ padding: "var(--ov-space-4) var(--ov-space-5)", display: "grid", gap: "var(--ov-space-3)" }}>
        {keys.length > 0 && (
          <div style={{ display: "grid", gap: "var(--ov-space-1)" }}>
            {keys.map((k) => (
              <DiffRow key={k} label={k} before={(before ?? {})[k]} after={(after ?? {})[k]} />
            ))}
          </div>
        )}

        {change.provenance.length > 0 && (
          <div style={{ display: "grid", gap: "var(--ov-space-2)" }}>
            {change.provenance.map((p, i) => (
              <div key={i} style={{ display: "flex", flexWrap: "wrap", gap: "var(--ov-space-2)", alignItems: "center", fontSize: "var(--ov-text-sm)" }}>
                <span style={{ fontWeight: 600 }}>{p.path}</span>
                <span>{String(p.value)}</span>
                {p.assumption && <Badge tone="warning">⚑ assumption</Badge>}
                <Badge tone="neutral">source: {p.source}</Badge>
              </div>
            ))}
          </div>
        )}

        {change.warnings.map((w, i) => (
          <div key={i} role="alert" style={{ color: "var(--ov-warning)", fontSize: "var(--ov-text-sm)" }}>
            {w}
          </div>
        ))}

        {!decided && (
          <div style={{ display: "flex", gap: "var(--ov-space-2)", marginTop: "var(--ov-space-2)" }}>
            <Button variant="primary" size="sm" disabled={busy} onClick={() => onApprove?.(change.id)}>
              Approve
            </Button>
            <Button variant="secondary" size="sm" disabled={busy} onClick={() => onReject?.(change.id)}>
              Reject
            </Button>
          </div>
        )}
        {decided && <Badge tone={change.status === "approved" ? "success" : "neutral"}>{change.status}</Badge>}
      </div>
    </Card>
  );
}
