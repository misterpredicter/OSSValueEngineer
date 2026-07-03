/**
 * Sync-runs table (CA10). Every CRM/warehouse sync creates a `SyncRun` with status + row counters;
 * rejected rows carry per-row reasons (wrong-type / unmapped-metric / non-monotonic cursor), parsed
 * from the run's packed details. Gives admins trust in realized-value numbers (spec 6 story 3).
 */

import { Card, Table, Badge, EmptyState, type TableColumn, type BadgeTone } from "@/components/ui";
import { listSyncRuns, parseSyncRunRejects } from "@/server/services/integrationService";
import { settingsContext } from "../_lib/context";

interface Row {
  id: string;
  connectorId: string;
  kind: string;
  status: string;
  rowsRead: number;
  rowsApplied: number;
  rowsRejected: number;
  cursorAfter: string | null;
  errorMessage: string | null;
}

function statusTone(status: string): BadgeTone {
  if (status === "succeeded") return "success";
  if (status === "failed") return "danger";
  return "warning";
}

export default async function SyncRunsPage() {
  const ctx = await settingsContext();
  if (!ctx) return <Card title="Sync runs"><p>Sign in to view sync runs.</p></Card>;

  const runs = (await listSyncRuns(ctx)) as Row[];

  const columns: readonly TableColumn<Row>[] = [
    { key: "connectorId", header: "Connector", cell: (r) => r.connectorId },
    { key: "kind", header: "Kind", cell: (r) => r.kind },
    { key: "status", header: "Status", cell: (r) => <Badge tone={statusTone(r.status)}>{r.status}</Badge> },
    { key: "read", header: "Read", cell: (r) => r.rowsRead, align: "right" },
    { key: "applied", header: "Applied", cell: (r) => r.rowsApplied, align: "right" },
    { key: "rejected", header: "Rejected", cell: (r) => r.rowsRejected, align: "right" },
    {
      key: "reasons",
      header: "Reject reasons",
      cell: (r) => {
        const reasons = parseSyncRunRejects(r as never);
        if (reasons.length === 0) return "—";
        const counts = new Map<string, number>();
        for (const rj of reasons) counts.set(rj.reason, (counts.get(rj.reason) ?? 0) + 1);
        return [...counts.entries()].map(([reason, n]) => `${reason}×${n}`).join(", ");
      },
    },
  ];

  return (
    <Card title="Sync runs">
      {runs.length === 0 ? (
        <EmptyState title="No sync runs yet" description="Trigger a CRM pull or warehouse ingest to see run history here." />
      ) : (
        <Table columns={columns} rows={runs} rowKey={(r) => r.id} caption="Recent sync runs" />
      )}
    </Card>
  );
}
