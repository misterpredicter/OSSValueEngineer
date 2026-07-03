"use client";

/**
 * UseCaseEditor (CA6) — authoring surface for one use-case template: metadata (name / category /
 * description), property tags, the snapshot-semantics banner, and the embedded FormulaBuilder for
 * its calculation. The snapshot banner is load-bearing UX: it tells the author that editing this
 * template changes the LIBRARY only and never retro-mutates cases already instantiated from it
 * (blueprint R3). GlobalInputs are the one by-reference exception, called out in the banner.
 */

import { useState } from "react";
import { Badge, Card, Input, Select } from "@/components/ui";
import { FormulaBuilder } from "@/components/formula";
import type { DerivedRowDraft, GlobalRef, InputRowDraft } from "@/components/formula";
import type { PropertyCategoryView, UseCaseView } from "./types";

export interface UseCaseEditorProps {
  useCase: UseCaseView;
  builderInputs: InputRowDraft[];
  builderSubtotals: DerivedRowDraft[];
  builderTotals: DerivedRowDraft[];
  globals: GlobalRef[];
  propertyCategories?: PropertyCategoryView[];
  canEdit?: boolean;
}

const CATEGORIES = ["cost", "revenue", "risk"] as const;

export function UseCaseEditor({
  useCase,
  builderInputs,
  builderSubtotals,
  builderTotals,
  globals,
  propertyCategories = [],
  canEdit = true,
}: UseCaseEditorProps) {
  const [name, setName] = useState(useCase.name);
  const [category, setCategory] = useState(useCase.valueCategory);
  const [description, setDescription] = useState(useCase.description ?? "");
  const [tags, setTags] = useState<string[]>(useCase.propertyValueIds);

  function toggleTag(id: string) {
    setTags((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  return (
    <div style={{ display: "grid", gap: "var(--ov-space-4)" }}>
      {/* Snapshot-semantics banner */}
      <div
        data-testid="snapshot-banner"
        role="note"
        style={{
          border: "1px solid var(--ov-border)",
          background: "var(--ov-accent-100, #eef4ff)",
          borderRadius: "var(--ov-radius-md)",
          padding: "var(--ov-space-3)",
          fontSize: "var(--ov-text-sm)",
        }}
      >
        <strong>Snapshot semantics.</strong> Editing this template updates the framework library only. Business cases already
        built from it keep their own snapshot and are not changed — except linked <em>global inputs</em>, which propagate by
        reference.
      </div>

      <Card title="Use case">
        <div style={{ display: "grid", gap: "var(--ov-space-3)", gridTemplateColumns: "2fr 1fr" }}>
          <Input label="Name" value={name} disabled={!canEdit} onChange={(e) => setName(e.target.value)} />
          <Select
            label="Value category"
            value={category}
            disabled={!canEdit}
            options={CATEGORIES.map((c) => ({ value: c, label: c }))}
            onChange={(e) => setCategory(e.target.value)}
          />
          <div style={{ gridColumn: "1 / -1" }}>
            <Input label="Description" value={description} disabled={!canEdit} onChange={(e) => setDescription(e.target.value)} />
          </div>
        </div>
      </Card>

      {propertyCategories.length > 0 && (
        <Card title="Property tags">
          <div style={{ display: "grid", gap: "var(--ov-space-2)" }}>
            {propertyCategories.map((cat) => (
              <div key={cat.id} style={{ display: "flex", gap: "var(--ov-space-2)", flexWrap: "wrap", alignItems: "center" }}>
                <span style={{ fontSize: "var(--ov-text-sm)", fontWeight: 600 }}>{cat.name}:</span>
                {cat.values.map((v) => {
                  const on = tags.includes(v.id);
                  return (
                    <button
                      key={v.id}
                      type="button"
                      aria-pressed={on}
                      disabled={!canEdit}
                      onClick={() => toggleTag(v.id)}
                      style={{
                        cursor: canEdit ? "pointer" : "not-allowed",
                        borderRadius: "var(--ov-radius-pill)",
                        border: `1px solid ${on ? "var(--ov-accent)" : "var(--ov-border)"}`,
                        background: on ? "var(--ov-accent-100, #eef)" : "var(--ov-surface)",
                        padding: "2px 10px",
                        fontSize: "var(--ov-text-sm)",
                      }}
                    >
                      {v.label}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        </Card>
      )}

      <div>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "var(--ov-space-2)" }}>
          <h2 style={{ fontSize: "var(--ov-text-lg)", margin: 0 }}>Calculation</h2>
          <Badge tone="neutral">stored as AST</Badge>
        </div>
        <FormulaBuilder
          initialInputs={builderInputs}
          initialSubtotals={builderSubtotals}
          initialTotals={builderTotals}
          globals={globals}
          canEdit={canEdit}
        />
      </div>
    </div>
  );
}
