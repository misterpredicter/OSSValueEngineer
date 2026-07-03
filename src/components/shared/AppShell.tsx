import type { ReactNode } from "react";

export interface NavItem {
  label: string;
  href: string;
  /** Single-glyph icon (emoji/text) shown in the collapsed rail. */
  icon: string;
  active?: boolean;
}

export interface AppShellProps {
  nav: readonly NavItem[];
  /** Top-right slot (mock-mode badge, user menu). */
  headerRight?: ReactNode;
  children: ReactNode;
}

/**
 * The authed internal shell: a persistent left nav rail + a main content column (blueprint §B.1,
 * Spec 5 layout). Server-component friendly (no client state) — the rail is plain links so
 * navigation is real page loads, and the responsive collapse is pure CSS via the media wrapper.
 */
export function AppShell({ nav, headerRight, children }: AppShellProps) {
  return (
    <div style={{ display: "flex", minHeight: "100vh", background: "var(--ov-bg)" }}>
      <nav
        aria-label="Primary"
        style={{
          flex: "0 0 auto",
          width: 208,
          maxWidth: "40vw",
          borderRight: "1px solid var(--ov-border)",
          background: "var(--ov-surface)",
          padding: "var(--ov-space-4) var(--ov-space-3)",
          display: "flex",
          flexDirection: "column",
          gap: "var(--ov-space-1)",
        }}
      >
        <div style={{ fontWeight: 700, fontSize: "var(--ov-text-lg)", padding: "0 var(--ov-space-2) var(--ov-space-3)" }}>
          OpenValue
        </div>
        {nav.map((item) => (
          <a
            key={item.href}
            href={item.href}
            aria-current={item.active ? "page" : undefined}
            style={{
              display: "flex",
              alignItems: "center",
              gap: "var(--ov-space-2)",
              padding: "var(--ov-space-2) var(--ov-space-3)",
              borderRadius: "var(--ov-radius-md)",
              fontSize: "var(--ov-text-sm)",
              fontWeight: 600,
              color: item.active ? "var(--ov-accent-700)" : "var(--ov-text)",
              background: item.active ? "var(--ov-accent-100)" : "transparent",
              textDecoration: "none",
            }}
          >
            <span aria-hidden style={{ width: 18, textAlign: "center" }}>
              {item.icon}
            </span>
            {item.label}
          </a>
        ))}
      </nav>
      <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column" }}>
        {headerRight && (
          <header
            style={{
              display: "flex",
              justifyContent: "flex-end",
              alignItems: "center",
              gap: "var(--ov-space-3)",
              padding: "var(--ov-space-3) var(--ov-space-5)",
              borderBottom: "1px solid var(--ov-border)",
              background: "var(--ov-surface)",
            }}
          >
            {headerRight}
          </header>
        )}
        <main style={{ flex: 1, minWidth: 0, padding: "var(--ov-space-5)" }}>{children}</main>
      </div>
    </div>
  );
}

/** The standard internal nav set, with one item flagged active by key. */
export function internalNav(active?: string): NavItem[] {
  const items: NavItem[] = [
    { key: "home", label: "Cases", href: "/", icon: "▦" },
    { key: "framework", label: "Framework", href: "/framework", icon: "◆" },
    { key: "realization", label: "Realization", href: "/realization", icon: "▲" },
    { key: "analytics", label: "Analytics", href: "/analytics", icon: "▤" },
    { key: "settings", label: "Settings", href: "/settings", icon: "⚙" },
  ].map(({ key, ...rest }) => ({ ...rest, active: key === active })) as NavItem[];
  return items;
}
