"use client";

import { useState } from "react";
import { Modal, Tabs, Button, Input, Select } from "@/components/ui";

export interface ShareModalProps {
  open: boolean;
  onClose: () => void;
  businessCaseId: string;
  /** Origin for building the share URL (defaults to window origin at click time). */
  origin?: string;
}

interface ShareState {
  token: string | null;
  url: string | null;
  error: string | null;
  loading: boolean;
}

/**
 * ShareModal (Spec 5 C07) — INTERNAL sharing chrome. Progressive disclosure over three tabs:
 * Invite (email + role), Link (create/copy the external token URL), Access (choose which sections
 * the buyer sees). It is only ever mounted in Edit mode; the external `/share` present shell never
 * imports it, so internal tabs cannot appear to a buyer.
 *
 * The link tab calls CA9's documented endpoint `POST /api/v1/business-cases/{id}/share`. If that
 * endpoint is not live yet, we surface a graceful "sharing not available" state rather than
 * throwing — the modal degrades, the canvas keeps working.
 */
export function ShareModal({ open, onClose, businessCaseId, origin }: ShareModalProps) {
  const [share, setShare] = useState<ShareState>({ token: null, url: null, error: null, loading: false });
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("viewer");
  const [access, setAccess] = useState("present_readonly");
  const [showScenarios, setShowScenarios] = useState(false);
  const [showInvestment, setShowInvestment] = useState(false);

  async function createLink() {
    setShare((s) => ({ ...s, loading: true, error: null }));
    try {
      const res = await fetch(`/api/v1/business-cases/${businessCaseId}/share`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Idempotency-Key": `share-${businessCaseId}` },
        body: JSON.stringify({ accessLevel: access, requireEmailVerify: true }),
      });
      if (!res.ok) throw new Error(`share endpoint returned ${res.status}`);
      const data = (await res.json()) as { token?: string };
      if (!data.token) throw new Error("share endpoint did not return a token");
      const base = origin ?? (typeof window !== "undefined" ? window.location.origin : "");
      setShare({ token: data.token, url: `${base}/share/${data.token}`, error: null, loading: false });
    } catch (e) {
      setShare({
        token: null,
        url: null,
        loading: false,
        error: e instanceof Error ? e.message : "Sharing is not available yet.",
      });
    }
  }

  const items = [
    {
      id: "invite",
      label: "Invite",
      content: (
        <div style={{ display: "grid", gap: "var(--ov-space-3)" }}>
          <Input
            label="Email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="champion@buyer.com"
          />
          <Select
            label="Role"
            value={role}
            onChange={(e) => setRole(e.target.value)}
            options={[
              { value: "viewer", label: "Viewer" },
              { value: "commenter", label: "Commenter" },
            ]}
          />
          <p style={{ fontSize: "var(--ov-text-xs)", color: "var(--ov-text-muted)", margin: 0 }}>
            The buyer verifies their email before viewing. No account required.
          </p>
        </div>
      ),
    },
    {
      id: "link",
      label: "Link",
      content: (
        <div style={{ display: "grid", gap: "var(--ov-space-3)" }}>
          <Select
            label="Access level"
            value={access}
            onChange={(e) => setAccess(e.target.value)}
            options={[
              { value: "present_readonly", label: "Present (read-only)" },
              { value: "comment", label: "Present + comment" },
            ]}
          />
          {share.url ? (
            <Input label="Shareable link" readOnly value={share.url} onFocus={(e) => e.currentTarget.select()} />
          ) : (
            <Button onClick={createLink} disabled={share.loading}>
              {share.loading ? "Creating…" : "Create live link"}
            </Button>
          )}
          {share.error && (
            <p role="alert" style={{ fontSize: "var(--ov-text-xs)", color: "var(--ov-danger)", margin: 0 }}>
              {share.error}
            </p>
          )}
        </div>
      ),
    },
    {
      id: "access",
      label: "Buyer sees",
      content: (
        <div style={{ display: "grid", gap: "var(--ov-space-2)" }}>
          <p style={{ fontSize: "var(--ov-text-xs)", color: "var(--ov-text-muted)", margin: 0 }}>
            Progressive disclosure — hidden by default. The value story always shows; these add
            detail.
          </p>
          <label style={{ display: "flex", gap: "var(--ov-space-2)", alignItems: "center" }}>
            <input type="checkbox" checked={showScenarios} onChange={(e) => setShowScenarios(e.target.checked)} />
            Scenarios comparison
          </label>
          <label style={{ display: "flex", gap: "var(--ov-space-2)", alignItems: "center" }}>
            <input type="checkbox" checked={showInvestment} onChange={(e) => setShowInvestment(e.target.checked)} />
            Investment detail
          </label>
        </div>
      ),
    },
  ];

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Share business case"
      footer={
        <Button variant="secondary" onClick={onClose}>
          Done
        </Button>
      }
    >
      <Tabs items={items} />
    </Modal>
  );
}
