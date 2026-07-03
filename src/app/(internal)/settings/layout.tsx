/**
 * Settings area shell (CA10-owned). Minimal admin surface: integrations, sync runs, BYOM, and an
 * audit-log viewer. Deliberately utilitarian — this is the RevOps/admin console, not the seller
 * workspace (spec 6 §7). A sibling nav links the sub-pages; each page fetches through the service
 * layer with a server-built `AuthContext` (no client identity).
 */

import type { ReactNode } from "react";
import Link from "next/link";

const NAV = [
  { href: "/settings/integrations", label: "Integrations" },
  { href: "/settings/sync-runs", label: "Sync runs" },
  { href: "/settings/byom", label: "BYOM servers" },
  { href: "/settings/audit", label: "Audit log" },
];

export default function SettingsLayout({ children }: { children: ReactNode }) {
  return (
    <div style={{ display: "flex", gap: "var(--ov-space-6)", padding: "var(--ov-space-6)", alignItems: "flex-start" }}>
      <nav aria-label="Settings" style={{ minWidth: 180, display: "flex", flexDirection: "column", gap: "var(--ov-space-2)" }}>
        <h1 style={{ fontSize: "var(--ov-text-lg)", margin: "0 0 var(--ov-space-3)" }}>Settings</h1>
        {NAV.map((item) => (
          <Link key={item.href} href={item.href} style={{ color: "var(--ov-text)", textDecoration: "none", padding: "var(--ov-space-2)" }}>
            {item.label}
          </Link>
        ))}
      </nav>
      <main style={{ flex: 1, minWidth: 0 }}>{children}</main>
    </div>
  );
}
