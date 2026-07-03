/**
 * ROI guardrail page (CA6) — the min/max ROI band editor. Server component loads the current
 * guardrail; the editor persists via `frameworkAuthoring.setRoiGuardrail` (wired by the transport
 * layer). Authoring is self-serve for anyone with `edit` (no admin gate — blueprint C6).
 */

import { RoiGuardrailEditor } from "@/components/framework";
import { can } from "@/server/auth/types";
import { currentContext, loadGuardrail } from "../_data";

export const metadata = { title: "ROI guardrail — OpenValue" };

const shell: React.CSSProperties = { maxWidth: 720, margin: "0 auto", padding: "var(--ov-space-6) var(--ov-space-5)" };

export default async function GuardrailPage() {
  const ctx = await currentContext();
  if (!ctx) {
    return (
      <main style={shell}>
        <p>Please sign in to edit the ROI guardrail.</p>
      </main>
    );
  }
  const guardrail = await loadGuardrail(ctx);
  return (
    <main style={shell}>
      <a href="/framework" style={{ fontSize: "var(--ov-text-sm)" }}>
        ← Back to framework
      </a>
      <h1 style={{ fontSize: "var(--ov-text-2xl)", margin: "var(--ov-space-3) 0" }}>ROI guardrail</h1>
      <RoiGuardrailEditor initial={guardrail} canEdit={can(ctx, "edit")} />
    </main>
  );
}
