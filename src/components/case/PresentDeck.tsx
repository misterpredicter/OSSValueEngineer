"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";

export interface Slide {
  id: string;
  title: string;
  content: ReactNode;
}

export interface PresentDeckProps {
  slides: readonly Slide[];
  /** Deck title shown on the outline + first slide chrome (e.g. the case name). */
  title: string;
  /** Present mode is a toggle, not an export — callers pass a way back to Edit (internal only). */
  onExit?: () => void;
}

/**
 * PresentDeck (Spec 5 C18) — full-bleed linear section paging with arrow-key / space navigation,
 * an outline jump list, and a title header. Deterministic client render (the web-first
 * replacement for a deck export). Used by BOTH internal Present mode and the external `/share`
 * present shell — the SAME component tree, three modes (blueprint acceptance). The external caller
 * simply passes redacted slides and no `onExit`, so no editing chrome is present.
 */
export function PresentDeck({ slides, title, onExit }: PresentDeckProps) {
  const [index, setIndex] = useState(0);
  const count = slides.length;

  const go = useCallback(
    (delta: number) => {
      setIndex((i) => Math.min(count - 1, Math.max(0, i + delta)));
    },
    [count],
  );

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "ArrowRight" || e.key === "PageDown" || e.key === " ") {
        e.preventDefault();
        go(1);
      } else if (e.key === "ArrowLeft" || e.key === "PageUp") {
        e.preventDefault();
        go(-1);
      } else if (e.key === "Home") {
        e.preventDefault();
        setIndex(0);
      } else if (e.key === "End") {
        e.preventDefault();
        setIndex(count - 1);
      } else if (e.key === "Escape" && onExit) {
        onExit();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go, count, onExit]);

  const current = slides[index];
  if (!current) return null;

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        minHeight: "100vh",
        background: "var(--ov-surface)",
      }}
    >
      <header
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "var(--ov-space-3)",
          padding: "var(--ov-space-3) var(--ov-space-5)",
          borderBottom: "1px solid var(--ov-border)",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "var(--ov-space-3)" }}>
          <span aria-hidden style={{ fontWeight: 800, color: "var(--ov-accent-600)" }}>
            ◆
          </span>
          <strong>{title}</strong>
        </div>
        <nav aria-label="Slide outline" style={{ display: "flex", gap: "var(--ov-space-1)", flexWrap: "wrap" }}>
          {slides.map((s, i) => (
            <button
              key={s.id}
              type="button"
              aria-current={i === index ? "true" : undefined}
              onClick={() => setIndex(i)}
              style={{
                appearance: "none",
                border: "none",
                background: i === index ? "var(--ov-accent-100)" : "transparent",
                color: i === index ? "var(--ov-accent-700)" : "var(--ov-text-muted)",
                padding: "4px 8px",
                borderRadius: "var(--ov-radius-sm)",
                fontSize: "var(--ov-text-xs)",
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              {s.title}
            </button>
          ))}
          {onExit && (
            <button
              type="button"
              onClick={onExit}
              style={{
                appearance: "none",
                border: "1px solid var(--ov-border)",
                background: "var(--ov-surface)",
                padding: "4px 10px",
                borderRadius: "var(--ov-radius-md)",
                fontSize: "var(--ov-text-xs)",
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              Back to editing
            </button>
          )}
        </nav>
      </header>

      <section
        aria-roledescription="slide"
        aria-label={`${current.title}. Slide ${index + 1} of ${count}.`}
        style={{
          flex: 1,
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          padding: "var(--ov-space-8) clamp(24px, 8vw, 120px)",
          maxWidth: 1100,
          margin: "0 auto",
          width: "100%",
        }}
      >
        <h2 style={{ fontSize: "var(--ov-text-2xl)", marginTop: 0 }}>{current.title}</h2>
        <div>{current.content}</div>
      </section>

      <footer
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "var(--ov-space-3) var(--ov-space-5)",
          borderTop: "1px solid var(--ov-border)",
          color: "var(--ov-text-muted)",
          fontSize: "var(--ov-text-sm)",
        }}
      >
        <button type="button" onClick={() => go(-1)} disabled={index === 0} style={navBtn}>
          ← Previous
        </button>
        <span aria-live="polite">
          {index + 1} / {count}
        </span>
        <button type="button" onClick={() => go(1)} disabled={index === count - 1} style={navBtn}>
          Next →
        </button>
      </footer>
    </div>
  );
}

const navBtn: React.CSSProperties = {
  appearance: "none",
  border: "1px solid var(--ov-border)",
  background: "var(--ov-surface)",
  padding: "6px 12px",
  borderRadius: "var(--ov-radius-md)",
  fontSize: "var(--ov-text-sm)",
  fontWeight: 600,
  cursor: "pointer",
  color: "var(--ov-text)",
};
