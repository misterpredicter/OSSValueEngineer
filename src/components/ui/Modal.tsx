"use client";

import type { ReactNode } from "react";
import { useCallback, useEffect, useId, useRef } from "react";

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  /** Accessible description id target; if omitted, no aria-describedby is set. */
  labelledBy?: string;
}

const FOCUSABLE =
  'a[href],button:not([disabled]),textarea:not([disabled]),input:not([disabled]),select:not([disabled]),[tabindex]:not([tabindex="-1"])';

/**
 * Accessible modal dialog: role="dialog" aria-modal, Escape to close, click-outside to
 * close, focus moved in on open and trapped within, restored to the opener on close.
 * Rendered inline (no portal dependency) — fine for the MVP; CA5 may promote to a portal.
 */
export function Modal({ open, onClose, title, children, footer, labelledBy }: ModalProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const restoreRef = useRef<HTMLElement | null>(null);
  const titleId = useId();

  const onKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
        return;
      }
      if (e.key === "Tab") {
        const nodes = dialogRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE);
        if (!nodes || nodes.length === 0) {
          e.preventDefault();
          return;
        }
        const first = nodes[0]!;
        const last = nodes[nodes.length - 1]!;
        const activeEl = document.activeElement;
        if (e.shiftKey && activeEl === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && activeEl === last) {
          e.preventDefault();
          first.focus();
        }
      }
    },
    [onClose],
  );

  useEffect(() => {
    if (!open) return;
    restoreRef.current = (document.activeElement as HTMLElement) ?? null;
    const node = dialogRef.current;
    const focusTarget = node?.querySelector<HTMLElement>(FOCUSABLE) ?? node;
    focusTarget?.focus();
    return () => {
      restoreRef.current?.focus?.();
    };
  }, [open]);

  if (!open) return null;

  return (
    <div
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(20,23,30,0.45)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "var(--ov-space-5)",
        zIndex: 1000,
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy ?? titleId}
        tabIndex={-1}
        onKeyDown={onKeyDown}
        style={{
          background: "var(--ov-surface)",
          borderRadius: "var(--ov-radius-lg)",
          boxShadow: "var(--ov-shadow-2)",
          width: "min(560px, 100%)",
          maxHeight: "90vh",
          overflow: "auto",
          outline: "none",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "var(--ov-space-4) var(--ov-space-5)", borderBottom: "1px solid var(--ov-border)" }}>
          <h2 id={titleId} style={{ margin: 0, fontSize: "var(--ov-text-lg)" }}>
            {title}
          </h2>
          <button
            type="button"
            aria-label="Close dialog"
            onClick={onClose}
            style={{ appearance: "none", background: "transparent", border: "none", cursor: "pointer", fontSize: "var(--ov-text-lg)", color: "var(--ov-text-muted)", lineHeight: 1 }}
          >
            ×
          </button>
        </div>
        <div style={{ padding: "var(--ov-space-5)" }}>{children}</div>
        {footer && (
          <div style={{ display: "flex", justifyContent: "flex-end", gap: "var(--ov-space-2)", padding: "var(--ov-space-4) var(--ov-space-5)", borderTop: "1px solid var(--ov-border)" }}>
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
