"use client";

/**
 * AgentChatPanel (Spec 4 §6.1, §14) — the right-dock VE-agent chat: a message stream, inline
 * ApprovalCards for staged writes, a pending-changes badge, an undo control, and a provider
 * indicator ("Mock mode — offline" vs "Anthropic") so a reviewer always knows what produced a
 * suggestion. Drives the `/api/agent/*` endpoints; all writes go through the approval loop.
 *
 * Presentational + fetch-driven; no direct mutations. Built on the frozen CA5 UI primitives.
 */

import { useCallback, useState } from "react";
import { Card, Button, Badge, Input, Select } from "@/components/ui";
import { ApprovalCard, type ApprovalCardData } from "./ApprovalCard";

interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

const INTENTS = [
  { value: "draft_case", label: "Draft a business case" },
  { value: "suggest_use_cases", label: "Suggest use cases" },
  { value: "fill_inputs", label: "Fill inputs" },
  { value: "draft_hypothesis", label: "Draft a value hypothesis" },
  { value: "explain", label: "Explain the case" },
];

export interface AgentChatPanelProps {
  sessionId: string;
  provider?: string;
  /** Inject a fetch for tests/storybook; defaults to window.fetch. */
  fetchImpl?: typeof fetch;
}

export function AgentChatPanel({ sessionId, provider = "mock", fetchImpl }: AgentChatPanelProps) {
  const doFetch = fetchImpl ?? fetch;
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [changes, setChanges] = useState<ApprovalCardData[]>([]);
  const [draft, setDraft] = useState("");
  const [intent, setIntent] = useState("explain");
  const [busy, setBusy] = useState(false);
  const [providerLabel, setProviderLabel] = useState(provider);

  const pending = changes.filter((c) => c.status === "pending").length;

  const send = useCallback(async () => {
    if (!draft.trim() || busy) return;
    setBusy(true);
    setMessages((m) => [...m, { role: "user", content: draft }]);
    try {
      const res = await doFetch(`/api/agent/sessions/${sessionId}/messages`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ message: draft, intent }),
      });
      const data = await res.json();
      setProviderLabel(data.provider ?? providerLabel);
      setMessages((m) => [...m, { role: "assistant", content: data.assistantMessage ?? "" }]);
      const staged: ApprovalCardData[] = (data.proposedChanges ?? []).map((c: Record<string, unknown>) => ({
        id: c.id as string,
        kind: c.kind as string,
        targetRef: c.targetRef as string,
        diffSummary: (c.diffSummaryJson as ApprovalCardData["diffSummary"]) ?? { before: null, after: null },
        provenance: (c.provenanceJson as ApprovalCardData["provenance"]) ?? [],
        warnings: (c.warningsJson as string[]) ?? [],
        status: (c.status as string) ?? "pending",
      }));
      setChanges((prev) => [...prev, ...staged]);
      setDraft("");
    } finally {
      setBusy(false);
    }
  }, [draft, intent, busy, sessionId, doFetch, providerLabel]);

  const decide = useCallback(
    async (id: string, action: "approve" | "reject") => {
      setBusy(true);
      try {
        await doFetch(`/api/agent/changes/${id}/${action}`, { method: "POST" });
        setChanges((prev) => prev.map((c) => (c.id === id ? { ...c, status: action === "approve" ? "approved" : "rejected" } : c)));
      } finally {
        setBusy(false);
      }
    },
    [doFetch],
  );

  const undo = useCallback(async () => {
    setBusy(true);
    try {
      await doFetch(`/api/agent/sessions/${sessionId}/undo`, { method: "POST" });
    } finally {
      setBusy(false);
    }
  }, [doFetch, sessionId]);

  return (
    <Card
      title="Value Engineer"
      actions={
        <div style={{ display: "flex", gap: "var(--ov-space-2)", alignItems: "center" }}>
          <Badge tone={providerLabel === "mock" ? "neutral" : "accent"}>
            {providerLabel === "mock" ? "Mock mode — offline" : `Provider: ${providerLabel}`}
          </Badge>
          {pending > 0 && <Badge tone="warning">{pending} pending</Badge>}
          <Button variant="ghost" size="sm" onClick={undo} disabled={busy}>
            Undo
          </Button>
        </div>
      }
      style={{ display: "flex", flexDirection: "column", maxHeight: "100%" }}
    >
      <div style={{ padding: "var(--ov-space-4) var(--ov-space-5)", overflowY: "auto", display: "grid", gap: "var(--ov-space-3)" }}>
        {messages.map((m, i) => (
          <div key={i} style={{ display: "grid", gap: 4 }}>
            <span style={{ fontSize: "var(--ov-text-xs)", color: "var(--ov-neutral-500)" }}>{m.role}</span>
            <div style={{ whiteSpace: "pre-wrap", fontSize: "var(--ov-text-sm)" }}>{m.content}</div>
          </div>
        ))}
        {changes.map((c) => (
          <ApprovalCard
            key={c.id}
            change={c}
            busy={busy}
            onApprove={(id) => decide(id, "approve")}
            onReject={(id) => decide(id, "reject")}
          />
        ))}
      </div>

      <div style={{ display: "flex", gap: "var(--ov-space-2)", padding: "var(--ov-space-4) var(--ov-space-5)", borderTop: "1px solid var(--ov-border)" }}>
        <Select value={intent} onChange={(e) => setIntent(e.target.value)} options={INTENTS} aria-label="Agent intent" />
        <Input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Ask the Value Engineer…"
          onKeyDown={(e) => {
            if (e.key === "Enter") void send();
          }}
          style={{ flex: 1 }}
        />
        <Button variant="primary" onClick={() => void send()} disabled={busy || !draft.trim()}>
          Send
        </Button>
      </div>
    </Card>
  );
}
