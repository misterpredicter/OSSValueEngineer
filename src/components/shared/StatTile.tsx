import type { ReactNode } from "react";

export interface StatTileProps {
  label: ReactNode;
  value: ReactNode;
  /** Optional secondary line under the value. */
  hint?: ReactNode;
  /** Optional right-aligned adornment (e.g. a guardrail chip). */
  adornment?: ReactNode;
  tone?: "neutral" | "accent" | "warning";
}

const toneColor: Record<NonNullable<StatTileProps["tone"]>, string> = {
  neutral: "var(--ov-text)",
  accent: "var(--ov-accent-600)",
  warning: "var(--ov-warning)",
};

/**
 * A single headline metric (benefit / ROI / payback) for the RoiHeader. Composite over tokens;
 * no new primitives. Value is emphasised; label is a quiet uppercase eyebrow.
 */
export function StatTile({ label, value, hint, adornment, tone = "neutral" }: StatTileProps) {
  return (
    <div
      style={{
        flex: "1 1 140px",
        minWidth: 140,
        padding: "var(--ov-space-3) var(--ov-space-4)",
        border: "1px solid var(--ov-border)",
        borderRadius: "var(--ov-radius-md)",
        background: "var(--ov-surface)",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "var(--ov-space-2)" }}>
        <span
          style={{
            fontSize: "var(--ov-text-xs)",
            fontWeight: 600,
            letterSpacing: "0.04em",
            textTransform: "uppercase",
            color: "var(--ov-text-muted)",
          }}
        >
          {label}
        </span>
        {adornment}
      </div>
      <div style={{ fontSize: "var(--ov-text-xl)", fontWeight: 700, color: toneColor[tone], marginTop: 2 }}>{value}</div>
      {hint && <div style={{ fontSize: "var(--ov-text-xs)", color: "var(--ov-text-muted)" }}>{hint}</div>}
    </div>
  );
}
