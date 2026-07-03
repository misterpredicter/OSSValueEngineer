/**
 * Audit-log viewer (CA10 stub over CA2's audit data). Read-only window onto the append-only,
 * hash-chained `AuditEvent` stream (spec 6 §4.7). Admin-gated. This is a minimal viewer — CA2 owns
 * the audit primitives and richer filtering/verification lands there; this page links admins to the
 * data so integration events (`integration.connected`, `integration.sync`, `byom.added`,
 * `ssrf.blocked`) are visible.
 */

import { Card, Table, Badge, EmptyState, type TableColumn, type BadgeTone } from "@/components/ui";
import { can } from "@/server/auth/types";
import { createDefaultTenantRepo } from "@/server/db/tenantRepo";
import { settingsContext } from "../_lib/context";

interface Row {
  id: string;
  seq: number;
  action: string;
  outcome: string;
  surface: string;
  objectType: string | null;
  timestamp: Date;
}

function outcomeTone(outcome: string): BadgeTone {
  if (outcome === "success") return "success";
  if (outcome === "denied" || outcome === "error") return "danger";
  return "neutral";
}

export default async function AuditPage() {
  const ctx = await settingsContext();
  if (!ctx) return <Card title="Audit log"><p>Sign in to view the audit log.</p></Card>;
  if (!can(ctx, "admin")) return <Card title="Audit log"><p>Admin access required.</p></Card>;

  const repo = createDefaultTenantRepo();
  const rows = await repo.findMany<Row>("AuditEvent", ctx.workspaceId, {}, { orderBy: { seq: "desc" }, take: 100 });

  const columns: readonly TableColumn<Row>[] = [
    { key: "seq", header: "#", cell: (r) => r.seq, align: "right" },
    { key: "action", header: "Action", cell: (r) => r.action },
    { key: "object", header: "Object", cell: (r) => r.objectType ?? "—" },
    { key: "outcome", header: "Outcome", cell: (r) => <Badge tone={outcomeTone(r.outcome)}>{r.outcome}</Badge> },
    { key: "surface", header: "Surface", cell: (r) => r.surface },
  ];

  return (
    <Card title="Audit log" actions={<Badge tone="accent">hash-chained</Badge>}>
      <p style={{ marginTop: 0, color: "var(--ov-text-muted)" }}>
        Append-only, per-workspace hash-chained events. Showing the 100 most recent.
      </p>
      {rows.length === 0 ? (
        <EmptyState title="No audit events" description="Actions across the workspace will appear here." />
      ) : (
        <Table columns={columns} rows={rows} rowKey={(r) => r.id} caption="Recent audit events" />
      )}
    </Card>
  );
}
