import type { HTMLAttributes, ReactNode } from "react";

export interface CardProps extends Omit<HTMLAttributes<HTMLDivElement>, "title"> {
  /** Optional header title rendered above the body. */
  title?: ReactNode;
  /** Optional actions rendered opposite the title. */
  actions?: ReactNode;
  padded?: boolean;
}

/** Surface container with token-driven border, radius, and shadow. Unstyled-ish base primitive. */
export function Card({ title, actions, padded = true, children, style, ...rest }: CardProps) {
  return (
    <div
      style={{
        background: "var(--ov-surface)",
        border: "1px solid var(--ov-border)",
        borderRadius: "var(--ov-radius-lg)",
        boxShadow: "var(--ov-shadow-1)",
        ...style,
      }}
      {...rest}
    >
      {(title || actions) && (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "var(--ov-space-3)",
            padding: "var(--ov-space-4) var(--ov-space-5)",
            borderBottom: "1px solid var(--ov-border)",
          }}
        >
          {title ? (
            <div style={{ fontWeight: 600, fontSize: "var(--ov-text-lg)" }}>{title}</div>
          ) : (
            <span />
          )}
          {actions && <div style={{ display: "flex", gap: "var(--ov-space-2)" }}>{actions}</div>}
        </div>
      )}
      <div style={{ padding: padded ? "var(--ov-space-5)" : 0 }}>{children}</div>
    </div>
  );
}
