"use client";

import { useEffect, useState } from "react";
import { Button, Input, EmptyState } from "@/components/ui";
import { PresentDeck } from "./PresentDeck";
import { externalSlides } from "./slides";
import type { ExternalCaseView } from "./types";

export interface ExternalPresentProps {
  token: string;
  /** Preloaded redacted view (used by tests / SSR); when absent the component fetches via CA9. */
  initialView?: ExternalCaseView | null;
  /** Skip the email gate (tests / already-verified cookie). */
  verified?: boolean;
}

type Phase = "gate" | "loading" | "ready" | "error";

/**
 * The external present shell for `/share/[token]` — present-first, NO account, NO internal chrome.
 * There is no ShareModal, no scenario switcher, no edit affordance, no guardrail: this component
 * only ever renders the redacted `ExternalCaseView` via PresentDeck. An email-verify gate stands
 * in front (CA9's `POST /api/share/{token}/verify` stub); on success it loads the redacted DTO
 * from `GET /api/share/{token}/present`. If those endpoints are not live yet it degrades to a
 * clear "not available" state rather than exposing anything.
 */
export function ExternalPresent({ token, initialView = null, verified = false }: ExternalPresentProps) {
  const [phase, setPhase] = useState<Phase>(initialView ? "ready" : verified ? "loading" : "gate");
  const [view, setView] = useState<ExternalCaseView | null>(initialView);
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function loadPresent() {
    setPhase("loading");
    try {
      const res = await fetch(`/api/share/${token}/present`);
      if (!res.ok) throw new Error(`present endpoint returned ${res.status}`);
      const data = (await res.json()) as ExternalCaseView;
      setView(data);
      setPhase("ready");
    } catch (e) {
      setError(e instanceof Error ? e.message : "This shared case is not available.");
      setPhase("error");
    }
  }

  useEffect(() => {
    if (phase === "loading" && !view) void loadPresent();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  async function verify(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const res = await fetch(`/api/share/${token}/verify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      if (!res.ok) throw new Error(`verify endpoint returned ${res.status}`);
      await loadPresent();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Verification is not available.");
      setPhase("error");
    }
  }

  if (phase === "ready" && view) {
    return <PresentDeck title={view.name} slides={externalSlides(view)} />;
  }

  if (phase === "error") {
    return (
      <div style={{ maxWidth: 480, margin: "10vh auto", padding: "var(--ov-space-5)" }}>
        <EmptyState
          icon="🔒"
          title="This shared case isn't available"
          description={error ?? "The link may have expired or been revoked."}
        />
      </div>
    );
  }

  if (phase === "loading") {
    return (
      <div style={{ maxWidth: 480, margin: "10vh auto", padding: "var(--ov-space-5)" }}>
        <EmptyState title="Loading…" description="Preparing the value case." />
      </div>
    );
  }

  // gate
  return (
    <div style={{ maxWidth: 420, margin: "12vh auto", padding: "var(--ov-space-5)" }}>
      <h1 style={{ fontSize: "var(--ov-text-xl)", marginTop: 0 }}>View this value case</h1>
      <p style={{ color: "var(--ov-text-muted)" }}>Enter your email to open the shared case. No account needed.</p>
      <form onSubmit={verify} style={{ display: "grid", gap: "var(--ov-space-3)" }}>
        <Input label="Email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        <Button type="submit">Continue</Button>
        {error && (
          <p role="alert" style={{ color: "var(--ov-danger)", fontSize: "var(--ov-text-sm)", margin: 0 }}>
            {error}
          </p>
        )}
      </form>
    </div>
  );
}
