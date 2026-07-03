/**
 * Settings landing — brief overview linking into the admin sub-pages.
 */

import Link from "next/link";
import { Card } from "@/components/ui";

export default function SettingsHome() {
  return (
    <Card title="Admin settings">
      <p style={{ marginTop: 0, color: "var(--ov-text-muted)" }}>
        Connect CRM and warehouse sources, monitor sync runs, register bring-your-own-MCP servers,
        and review the tamper-evident audit log.
      </p>
      <ul>
        <li>
          <Link href="/settings/integrations">Integrations</Link> — connect mock Salesforce/HubSpot and Snowflake/BigQuery.
        </li>
        <li>
          <Link href="/settings/sync-runs">Sync runs</Link> — row counts, status, and per-row reject reasons.
        </li>
        <li>
          <Link href="/settings/byom">BYOM servers</Link> — SSRF-validated, admin-only, calls disabled by default.
        </li>
        <li>
          <Link href="/settings/audit">Audit log</Link> — append-only, hash-chained events.
        </li>
      </ul>
    </Card>
  );
}
