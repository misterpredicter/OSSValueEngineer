/**
 * Global inputs page (CA6) — the workspace GlobalInputs manager with the "used by N use cases"
 * impact preview. Server component loads each global's impact blast-radius before render.
 */

import { GlobalInputsManager } from "@/components/framework";
import { currentContext, loadGlobalInputs } from "../_data";

export const metadata = { title: "Global inputs — OpenValue" };

const shell: React.CSSProperties = { maxWidth: 1080, margin: "0 auto", padding: "var(--ov-space-6) var(--ov-space-5)" };

export default async function GlobalInputsPage() {
  const ctx = await currentContext();
  if (!ctx) {
    return (
      <main style={shell}>
        <p>Please sign in to manage global inputs.</p>
      </main>
    );
  }
  const globals = await loadGlobalInputs(ctx);
  return (
    <main style={shell}>
      <a href="/framework" style={{ fontSize: "var(--ov-text-sm)" }}>
        ← Back to framework
      </a>
      <h1 style={{ fontSize: "var(--ov-text-2xl)", margin: "var(--ov-space-3) 0" }}>Global inputs</h1>
      <GlobalInputsManager globals={globals} />
    </main>
  );
}
