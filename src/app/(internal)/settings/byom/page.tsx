/**
 * BYOM servers (CA10). Admin registers a bring-your-own-MCP server URL; it passes the full SSRF
 * guard before storage and is stored DISABLED (external calls off by default, spec 6 §4.11).
 * Lists registered servers with their enabled/secret state.
 */

import { Card, Table, Badge, EmptyState, type TableColumn } from "@/components/ui";
import { listByomServers } from "@/server/services/integrationService";
import { settingsContext } from "../_lib/context";
import { ByomForm } from "./ByomForm";

interface Row {
  id: string;
  url: string;
  protoVersion: string;
  authKind: string;
  secretId: string | null;
  enabled: boolean;
}

export default async function ByomPage() {
  const ctx = await settingsContext();
  if (!ctx) return <Card title="BYOM servers"><p>Sign in to manage BYOM servers.</p></Card>;

  const servers = (await listByomServers(ctx)) as Row[];

  const columns: readonly TableColumn<Row>[] = [
    { key: "url", header: "URL", cell: (r) => r.url },
    { key: "proto", header: "Proto", cell: (r) => r.protoVersion },
    { key: "auth", header: "Auth", cell: (r) => r.authKind },
    { key: "secret", header: "Secret", cell: (r) => (r.secretId ? "•••• set" : "—") },
    { key: "enabled", header: "Calls", cell: (r) => <Badge tone={r.enabled ? "success" : "neutral"}>{r.enabled ? "enabled" : "disabled"}</Badge> },
  ];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "var(--ov-space-6)" }}>
      <Card title="Register a BYOM server">
        <p style={{ marginTop: 0, color: "var(--ov-text-muted)" }}>
          Admin-only. The URL is validated by the SSRF guard (https, public IP, no rebind) before it is stored. External
          calls stay disabled until an admin enables them.
        </p>
        <ByomForm />
      </Card>
      <Card title="Registered servers">
        {servers.length === 0 ? (
          <EmptyState title="No BYOM servers" description="Register a public https MCP endpoint above." />
        ) : (
          <Table columns={columns} rows={servers} rowKey={(r) => r.id} caption="BYOM servers" />
        )}
      </Card>
    </div>
  );
}
