import type { ReactNode } from "react";

export interface EmptyStateProps {
  title: ReactNode;
  description?: ReactNode;
  /** Optional call-to-action (e.g. a Button). */
  action?: ReactNode;
  icon?: ReactNode;
}

/** Neutral placeholder for empty lists/collections. Centered, token-driven. */
export function EmptyState({ title, description, action, icon }: EmptyStateProps) {
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        textAlign: "center",
        gap: "var(--ov-space-3)",
        padding: "var(--ov-space-8) var(--ov-space-5)",
        color: "var(--ov-text-muted)",
      }}
    >
      {icon && <div aria-hidden style={{ fontSize: "var(--ov-text-2xl)" }}>{icon}</div>}
      <div style={{ fontSize: "var(--ov-text-lg)", fontWeight: 600, color: "var(--ov-text)" }}>{title}</div>
      {description && <div style={{ maxWidth: 420 }}>{description}</div>}
      {action && <div style={{ marginTop: "var(--ov-space-2)" }}>{action}</div>}
    </div>
  );
}
