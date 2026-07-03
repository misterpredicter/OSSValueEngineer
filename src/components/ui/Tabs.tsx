"use client";

import type { ReactNode } from "react";
import { useId, useRef, useState } from "react";

export interface TabItem {
  id: string;
  label: ReactNode;
  content: ReactNode;
  disabled?: boolean;
}

export interface TabsProps {
  items: readonly TabItem[];
  defaultTabId?: string;
  /** Controlled active tab id. */
  activeId?: string;
  onChange?: (id: string) => void;
}

/**
 * Accessible tabs following the WAI-ARIA tabs pattern: roving arrow-key focus,
 * Home/End, aria-selected, aria-controls. Uncontrolled unless `activeId` is passed.
 */
export function Tabs({ items, defaultTabId, activeId, onChange }: TabsProps) {
  const base = useId();
  const enabled = items.filter((t) => !t.disabled);
  const [internal, setInternal] = useState<string>(
    defaultTabId ?? enabled[0]?.id ?? items[0]?.id ?? "",
  );
  const active = activeId ?? internal;
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  function select(id: string) {
    if (activeId === undefined) setInternal(id);
    onChange?.(id);
  }

  function onKeyDown(e: React.KeyboardEvent) {
    const idx = enabled.findIndex((t) => t.id === active);
    if (idx < 0) return;
    let next = idx;
    if (e.key === "ArrowRight" || e.key === "ArrowDown") next = (idx + 1) % enabled.length;
    else if (e.key === "ArrowLeft" || e.key === "ArrowUp") next = (idx - 1 + enabled.length) % enabled.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = enabled.length - 1;
    else return;
    e.preventDefault();
    const target = enabled[next];
    if (target) {
      select(target.id);
      tabRefs.current[target.id]?.focus();
    }
  }

  const activeItem = items.find((t) => t.id === active);

  return (
    <div>
      <div role="tablist" onKeyDown={onKeyDown} style={{ display: "flex", gap: "var(--ov-space-1)", borderBottom: "1px solid var(--ov-border)" }}>
        {items.map((t) => {
          const selected = t.id === active;
          return (
            <button
              key={t.id}
              ref={(el) => {
                tabRefs.current[t.id] = el;
              }}
              role="tab"
              type="button"
              id={`${base}-tab-${t.id}`}
              aria-selected={selected}
              aria-controls={`${base}-panel-${t.id}`}
              tabIndex={selected ? 0 : -1}
              disabled={t.disabled}
              onClick={() => select(t.id)}
              style={{
                appearance: "none",
                background: "transparent",
                border: "none",
                borderBottom: `2px solid ${selected ? "var(--ov-accent)" : "transparent"}`,
                padding: "var(--ov-space-2) var(--ov-space-3)",
                fontSize: "var(--ov-text-sm)",
                fontWeight: 600,
                color: selected ? "var(--ov-text)" : "var(--ov-text-muted)",
                cursor: t.disabled ? "not-allowed" : "pointer",
                marginBottom: -1,
              }}
            >
              {t.label}
            </button>
          );
        })}
      </div>
      {activeItem && (
        <div
          role="tabpanel"
          id={`${base}-panel-${activeItem.id}`}
          aria-labelledby={`${base}-tab-${activeItem.id}`}
          tabIndex={0}
          style={{ paddingTop: "var(--ov-space-4)" }}
        >
          {activeItem.content}
        </div>
      )}
    </div>
  );
}
