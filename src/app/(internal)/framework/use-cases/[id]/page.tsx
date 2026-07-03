/**
 * Use-case editor page (CA6) — metadata + property tags + snapshot banner + FormulaBuilder for
 * one template's calculation. Server component: loads the use-case detail (cross-tenant → 404 via
 * the service) and hydrates the editor. `canEdit` gates authoring self-serve (blueprint C6).
 */

import { notFound } from "next/navigation";
import { UseCaseEditor } from "@/components/framework";
import { NotFoundError } from "@/server/services/errors";
import { currentContext, loadEditor } from "../../_data";

const shell: React.CSSProperties = { maxWidth: 1080, margin: "0 auto", padding: "var(--ov-space-6) var(--ov-space-5)" };

export default async function UseCaseEditorPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await currentContext();
  if (!ctx) {
    return (
      <main style={shell}>
        <p>Please sign in to edit use cases.</p>
      </main>
    );
  }
  let data;
  try {
    data = await loadEditor(ctx, id);
  } catch (e) {
    if (e instanceof NotFoundError) notFound();
    throw e;
  }
  return (
    <main style={shell}>
      <a href="/framework" style={{ fontSize: "var(--ov-text-sm)" }}>
        ← Back to framework
      </a>
      <div style={{ marginTop: "var(--ov-space-3)" }}>
        <UseCaseEditor
          useCase={data.useCase}
          builderInputs={data.builderInputs}
          builderSubtotals={data.builderSubtotals}
          builderTotals={data.builderTotals}
          globals={data.globals}
          propertyCategories={data.propertyCategories}
          canEdit={data.canEdit}
        />
      </div>
    </main>
  );
}
