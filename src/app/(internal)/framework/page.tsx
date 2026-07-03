/**
 * Framework library page (CA6) — golden-path step 1 entry. Server component: resolves the auth
 * context, loads the framework use cases + property filters, and renders the searchable grid.
 */

import { FrameworkLibrary } from "@/components/framework";
import { currentContext, loadLibrary } from "./_data";

export const metadata = { title: "Value framework — OpenValue" };

const shell: React.CSSProperties = { maxWidth: 1080, margin: "0 auto", padding: "var(--ov-space-6) var(--ov-space-5)" };

export default async function FrameworkPage() {
  const ctx = await currentContext();
  if (!ctx) {
    return (
      <main style={shell}>
        <p>Please sign in to view the value framework.</p>
      </main>
    );
  }
  const data = await loadLibrary(ctx);
  return (
    <main style={shell}>
      <FrameworkLibrary frameworkName={data.frameworkName} useCases={data.useCases} propertyCategories={data.propertyCategories} />
      <nav style={{ marginTop: "var(--ov-space-5)", display: "flex", gap: "var(--ov-space-3)", fontSize: "var(--ov-text-sm)" }}>
        <a href="/framework/global-inputs">Global inputs</a>
        <a href="/framework/guardrail">ROI guardrail</a>
      </nav>
    </main>
  );
}
