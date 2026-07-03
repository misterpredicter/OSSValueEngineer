/**
 * Integrations list (CA10). Read-only list of connected CRM/warehouse integrations with status +
 * secret presence. The secret itself is never fetched (write-only API, spec 6 §4.8); we only show
 * whether one is set.
 */

import { Card, Table, Badge, EmptyState, type TableColumn } from "@/components/ui";
import { listIntegrations } from "@/server/services/integrationService";
import { settingsContext } from "../_lib/context";

interface Row {
  id: string;
  kind: string;
  connectorId: string;
  status: string;
  hasSecret: boolean;
  cadenceSeconds: number;
}

export default async function IntegrationsPage() {
  const ctx = await settingsContext();
  if (!ctx) return <Card title="Integrations"><p>Sign in to view integrations.</p></Card>;

  const integrations = (await listIntegrations(ctx)) as Row[];

  const columns: readonly TableColumn<Row>[] = [
    { key: "connectorId", header: "Connector", cell: (r) => r.connectorId },
    { key: "kind", header: "Kind", cell: (r) => <Badge tone="neutral">{r.kind}</Badge> },
    { key: "status", header: "Status", cell: (r) => <Badge tone={r.status === "connected" ? "success" : "neutral"}>{r.status}</Badge> },
    { key: "secret", header: "Secret", cell: (r) => (r.hasSecret ? "•••• set" : "—") },
    { key: "cadence", header: "Cadence", cell: (r) => `${r.cadenceSeconds}s` },
  ];

  return (
    <Card title="Integrations">
      {integrations.length === 0 ? (
        <EmptyState
          title="No integrations connected"
          description="Connect a mock CRM (Salesforce/HubSpot) or warehouse (Snowflake/BigQuery) source. Credentials are stored write-only and never returned."
        />
      ) : (
        <Table columns={columns} rows={integrations} rowKey={(r) => r.id} caption="Connected integrations" />
      )}
    </Card>
  );
}
