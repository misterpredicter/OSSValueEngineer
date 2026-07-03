"use client";

import { useId, useState, type ReactNode } from "react";

export interface FormulaTrailProps {
  /** The visible anchor (e.g. a subtotal/total value). */
  children: ReactNode;
  /** The plain-language "formula bar for humans" trail (from CA4 renderPlainLanguage). */
  trail: string;
  /** Optional heading inside the popover (e.g. the subtotal/total name). */
  label?: string;
}

/**
 * FormulaTrail — a hover/focus popover exposing the plain-language derivation of a computed
 * number so an AE can defend it to a CFO (Spec 5 U6). The trail text is pre-rendered on the
 * server by CA4's `renderPlainLanguage`; this component only reveals it. Accessible: the anchor
 * is a real button, the popover is `role="tooltip"` wired via `aria-describedby`, and it opens on
 * focus as well as hover so keyboard users get it too.
 */
export function FormulaTrail({ children, trail, label }: FormulaTrailProps) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <span style={{ position: "relative", display: "inline-flex" }}>
      <button
        type="button"
        aria-describedby={open ? id : undefined}
        onMouseEnter={() => setOpen(true)}
        onMouseLeave={() => setOpen(false)}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        style={{
          appearance: "none",
          background: "transparent",
          border: "none",
          borderBottom: "1px dotted var(--ov-neutral-400)",
          padding: 0,
          font: "inherit",
          color: "inherit",
          cursor: "help",
        }}
      >
        {children}
      </button>
      {open && (
        <span
          role="tooltip"
          id={id}
          style={{
            position: "absolute",
            bottom: "calc(100% + 6px)",
            left: 0,
            zIndex: 50,
            minWidth: 220,
            maxWidth: 340,
            padding: "var(--ov-space-2) var(--ov-space-3)",
            background: "var(--ov-neutral-900)",
            color: "var(--ov-neutral-0)",
            borderRadius: "var(--ov-radius-md)",
            boxShadow: "var(--ov-shadow-2)",
            fontSize: "var(--ov-text-xs)",
            lineHeight: 1.5,
            whiteSpace: "normal",
          }}
        >
          {label && <div style={{ fontWeight: 700, marginBottom: 2 }}>{label}</div>}
          {trail}
        </span>
      )}
    </span>
  );
}
