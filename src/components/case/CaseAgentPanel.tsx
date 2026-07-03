"use client";

import { useCallback, useEffect, useState } from "react";
import { Button, Card } from "@/components/ui";
import { AgentChatPanel } from "@/components/agent/AgentChatPanel";

/**
 * Mounts the AI Value Engineer for a case: lazily starts (or resumes) an agent session on demand,
 * then renders the chat + approval loop. Collapsed by default so the canvas stays uncluttered and
 * no session is created until the user opens the assistant. Offline-safe: the mock provider backs
 * it when no `ANTHROPIC_API_KEY` is set.
 */
export function CaseAgentPanel({ businessCaseId }: { businessCaseId: string }) {
  const [open, setOpen] = useState(false);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);

  const start = useCallback(async () => {
    setStarting(true);
    setError(null);
    try {
      const res = await fetch("/api/agent/sessions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ businessCaseId }),
      });
      if (!res.ok) throw new Error(`session start failed (${res.status})`);
      const data = await res.json();
      const id = data?.session?.id ?? data?.session?.sessionId ?? null;
      if (!id) throw new Error("no session id returned");
      setSessionId(id);
    } catch (e) {
      setError(e instanceof Error ? e.message : "could not start the assistant");
    } finally {
      setStarting(false);
    }
  }, [businessCaseId]);

  useEffect(() => {
    if (open && !sessionId && !starting) void start();
  }, [open, sessionId, starting, start]);

  if (!open) {
    return (
      <Card>
        <div style={{ display: "grid", gap: "var(--ov-space-2)" }}>
          <strong style={{ fontSize: "var(--ov-text-sm)" }}>AI Value Engineer</strong>
          <p style={{ margin: 0, fontSize: "var(--ov-text-sm)", color: "var(--ov-text-muted)" }}>
            Draft use cases, fill inputs, and write a value hypothesis. Every change is proposed for
            your review before it applies.
          </p>
          <Button onClick={() => setOpen(true)}>Open assistant</Button>
        </div>
      </Card>
    );
  }

  if (error) {
    return (
      <Card>
        <div style={{ display: "grid", gap: "var(--ov-space-2)" }}>
          <strong style={{ fontSize: "var(--ov-text-sm)" }}>AI Value Engineer</strong>
          <p style={{ margin: 0, fontSize: "var(--ov-text-sm)", color: "var(--ov-danger, #b4342b)" }}>{error}</p>
          <Button onClick={() => void start()}>Retry</Button>
        </div>
      </Card>
    );
  }

  if (!sessionId) {
    return (
      <Card>
        <p style={{ margin: 0, fontSize: "var(--ov-text-sm)", color: "var(--ov-text-muted)" }}>
          Starting the assistant…
        </p>
      </Card>
    );
  }

  return <AgentChatPanel sessionId={sessionId} />;
}
