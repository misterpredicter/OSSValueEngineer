import type { HTMLAttributes } from "react";

export type BadgeTone = "neutral" | "accent" | "success" | "warning" | "danger";

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: BadgeTone;
}

const tones: Record<BadgeTone, { bg: string; fg: string }> = {
  neutral: { bg: "var(--ov-neutral-100)", fg: "var(--ov-neutral-600)" },
  accent: { bg: "var(--ov-accent-100)", fg: "var(--ov-accent-700)" },
  success: { bg: "#dcf3e4", fg: "var(--ov-success)" },
  warning: { bg: "#f6ecd2", fg: "var(--ov-warning)" },
  danger: { bg: "#f6dcd8", fg: "var(--ov-danger)" },
};

/** Small status pill. Non-interactive; carries meaning via text, not color alone. */
export function Badge({ tone = "neutral", style, children, ...rest }: BadgeProps) {
  const { bg, fg } = tones[tone];
  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: "var(--ov-space-1)",
        padding: "2px 8px",
        borderRadius: "var(--ov-radius-pill)",
        fontSize: "var(--ov-text-xs)",
        fontWeight: 600,
        lineHeight: 1.5,
        background: bg,
        color: fg,
        ...style,
      }}
      {...rest}
    >
      {children}
    </span>
  );
}
