"use client";

/**
 * FormulaBuilder (CA6) — the composite for authoring a use-case calculation: typed input rows, a
 * ref-autocomplete combobox over local inputs/subtotals/totals + workspace globals, a live
 * preview computed with CA4's evaluator over sample values, and inline validation (unknown ref,
 * ambiguity, dependency cycles, distribution sums). All logic lives in `builderModel.ts`; this is
 * the thin, keyboard-accessible view over it built on CA5's frozen UI primitives.
 */

import { useMemo, useState } from "react";
import { Button, Input, Select, Badge, Card } from "@/components/ui";
import { render as renderAst } from "@/server/formula";
import {
  autocompleteSuggestions,
  buildRefCatalog,
  computePreview,
  parseFormula,
  validateDistributionPercent,
  validateDraft,
  type BuilderDraft,
  type DerivedRowDraft,
  type GlobalRef,
  type InputRowDraft,
  type InputType,
} from "./builderModel";

const INPUT_TYPES: InputType[] = ["Number", "Currency", "Percentage", "Duration", "Text"];

export interface FormulaBuilderProps {
  initialInputs?: InputRowDraft[];
  initialSubtotals?: DerivedRowDraft[];
  initialTotals?: DerivedRowDraft[];
  globals?: GlobalRef[];
  /** Self-serve gate: false renders the builder read-only (blueprint C6, `edit` required). */
  canEdit?: boolean;
  onChange?: (draft: BuilderDraft) => void;
}

export function FormulaBuilder({
  initialInputs = [],
  initialSubtotals = [],
  initialTotals = [],
  globals = [],
  canEdit = true,
  onChange,
}: FormulaBuilderProps) {
  const [inputs, setInputs] = useState<InputRowDraft[]>(initialInputs);
  const [subtotals, setSubtotals] = useState<DerivedRowDraft[]>(initialSubtotals);
  const [totals, setTotals] = useState<DerivedRowDraft[]>(initialTotals);
  const [acQuery, setAcQuery] = useState("");
  const [activeField, setActiveField] = useState<{ kind: "subtotal" | "total"; index: number } | null>(null);

  const draft = useMemo<BuilderDraft>(() => ({ inputs, subtotals, totals, globals }), [inputs, subtotals, totals, globals]);
  const catalog = useMemo(() => buildRefCatalog(draft), [draft]);
  const suggestions = useMemo(() => autocompleteSuggestions(catalog, acQuery), [catalog, acQuery]);
  const validation = useMemo(() => validateDraft(draft), [draft]);
  const preview = useMemo(() => computePreview(draft), [draft]);
  const distribution = useMemo(() => {
    const pcts = inputs.map((i) => i.distributionPct).filter((p): p is number => p !== null && p !== undefined);
    return pcts.length > 0 ? validateDistributionPercent(pcts) : null;
  }, [inputs]);

  function emit(next: Partial<BuilderDraft>) {
    onChange?.({ inputs, subtotals, totals, globals, ...next });
  }

  function patchInput(idx: number, patch: Partial<InputRowDraft>) {
    setInputs((prev) => {
      const next = prev.map((r, i) => (i === idx ? { ...r, ...patch } : r));
      emit({ inputs: next });
      return next;
    });
  }
  function addInput() {
    setInputs((prev) => {
      const next = [...prev, { refName: `input_${prev.length + 1}`, displayName: "New input", type: "Number" as InputType, sampleValue: 0 }];
      emit({ inputs: next });
      return next;
    });
  }
  function patchDerived(kind: "subtotal" | "total", idx: number, patch: Partial<DerivedRowDraft>) {
    const setter = kind === "subtotal" ? setSubtotals : setTotals;
    setter((prev) => {
      const next = prev.map((r, i) => (i === idx ? { ...r, ...patch } : r));
      emit({ [kind === "subtotal" ? "subtotals" : "totals"]: next });
      return next;
    });
  }
  function addDerived(kind: "subtotal" | "total") {
    const setter = kind === "subtotal" ? setSubtotals : setTotals;
    setter((prev) => {
      const n = prev.length + 1;
      const next = [...prev, { refName: `${kind}_${n}`, name: `${kind === "subtotal" ? "Subtotal" : "Total"} ${n}`, source: "" }];
      emit({ [kind === "subtotal" ? "subtotals" : "totals"]: next });
      return next;
    });
  }

  /** Insert a ref into the currently-focused formula field (the combobox action). */
  function insertRef(refName: string) {
    if (!activeField) return;
    const rows = activeField.kind === "subtotal" ? subtotals : totals;
    const cur = rows[activeField.index];
    if (!cur) return;
    const joined = cur.source.trim().length > 0 ? `${cur.source} ${refName}` : refName;
    patchDerived(activeField.kind, activeField.index, { source: joined });
  }

  const kindTone = { input: "neutral", subtotal: "accent", total: "success", global: "warning" } as const;

  return (
    <div style={{ display: "grid", gap: "var(--ov-space-4)" }}>
      {/* Inputs */}
      <Card title="Inputs">
        <div style={{ display: "grid", gap: "var(--ov-space-2)" }}>
          {inputs.map((row, idx) => (
            <div key={idx} style={{ display: "grid", gridTemplateColumns: "1.2fr 1.2fr 1fr 1fr 1fr", gap: "var(--ov-space-2)", alignItems: "end" }}>
              <Input label="Ref name" value={row.refName} disabled={!canEdit} onChange={(e) => patchInput(idx, { refName: e.target.value })} />
              <Input label="Display" value={row.displayName} disabled={!canEdit} onChange={(e) => patchInput(idx, { displayName: e.target.value })} />
              <Select
                label="Type"
                value={row.type}
                disabled={!canEdit}
                options={INPUT_TYPES.map((t) => ({ value: t, label: t }))}
                onChange={(e) => patchInput(idx, { type: e.target.value as InputType })}
              />
              <Input
                label="Sample"
                type="number"
                value={row.sampleValue ?? ""}
                disabled={!canEdit}
                onChange={(e) => patchInput(idx, { sampleValue: e.target.value === "" ? undefined : Number(e.target.value) })}
              />
              <Input
                label="Dist %"
                type="number"
                value={row.distributionPct ?? ""}
                disabled={!canEdit}
                onChange={(e) => patchInput(idx, { distributionPct: e.target.value === "" ? null : Number(e.target.value) })}
              />
            </div>
          ))}
          {canEdit && (
            <div>
              <Button variant="secondary" size="sm" onClick={addInput}>
                + Add input
              </Button>
            </div>
          )}
        </div>
      </Card>

      {/* Ref autocomplete combobox */}
      <Card title="Insert reference">
        <div style={{ display: "grid", gap: "var(--ov-space-2)" }}>
          <Input
            label="Search refs"
            placeholder="type to filter inputs, subtotals, globals…"
            value={acQuery}
            aria-label="ref autocomplete"
            disabled={!canEdit}
            onChange={(e) => setAcQuery(e.target.value)}
          />
          <ul role="listbox" aria-label="reference suggestions" style={{ display: "flex", flexWrap: "wrap", gap: "var(--ov-space-2)", listStyle: "none", padding: 0, margin: 0 }}>
            {suggestions.length === 0 ? (
              <li style={{ color: "var(--ov-text-muted)", fontSize: "var(--ov-text-sm)" }}>no matching references</li>
            ) : (
              suggestions.map((s) => (
                <li key={s.refName} role="option" aria-selected={false}>
                  <Button variant="ghost" size="sm" disabled={!canEdit || !activeField} onClick={() => insertRef(s.refName)}>
                    <Badge tone={kindTone[s.kind]}>{s.kind}</Badge> {s.refName}
                  </Button>
                </li>
              ))
            )}
          </ul>
          {!activeField && <p style={{ fontSize: "var(--ov-text-xs)", color: "var(--ov-text-muted)" }}>focus a formula field to insert a reference</p>}
        </div>
      </Card>

      {/* Derived formulas */}
      {(["subtotal", "total"] as const).map((kind) => {
        const rows = kind === "subtotal" ? subtotals : totals;
        return (
          <Card key={kind} title={kind === "subtotal" ? "Subtotals" : "Totals"}>
            <div style={{ display: "grid", gap: "var(--ov-space-2)" }}>
              {rows.map((row, idx) => {
                const parsed = parseFormula(row.source);
                return (
                  <div key={idx} style={{ display: "grid", gridTemplateColumns: "1fr 1fr 2fr", gap: "var(--ov-space-2)", alignItems: "start" }}>
                    <Input label="Ref name" value={row.refName} disabled={!canEdit} onChange={(e) => patchDerived(kind, idx, { refName: e.target.value })} />
                    <Input label="Name" value={row.name} disabled={!canEdit} onChange={(e) => patchDerived(kind, idx, { name: e.target.value })} />
                    <div style={{ display: "grid", gap: 4 }}>
                      <Input
                        label="Formula"
                        value={row.source}
                        disabled={!canEdit}
                        aria-label={`${kind} formula ${idx}`}
                        onFocus={() => setActiveField({ kind, index: idx })}
                        onChange={(e) => patchDerived(kind, idx, { source: e.target.value })}
                        error={row.source.trim() && !parsed.ok ? parsed.error : undefined}
                      />
                      {parsed.ok && row.source.trim() && (
                        <span style={{ fontSize: "var(--ov-text-xs)", color: "var(--ov-text-muted)" }}>reads: {renderAst(parsed.ast)}</span>
                      )}
                    </div>
                  </div>
                );
              })}
              {canEdit && (
                <div>
                  <Button variant="secondary" size="sm" onClick={() => addDerived(kind)}>
                    + Add {kind}
                  </Button>
                </div>
              )}
            </div>
          </Card>
        );
      })}

      {/* Live preview + validation */}
      <Card title="Live preview">
        {preview.ok ? (
          <div data-testid="preview-ok" style={{ display: "grid", gap: 4 }}>
            {Object.entries(preview.derived).map(([ref, val]) => (
              <div key={ref} style={{ display: "flex", justifyContent: "space-between", fontSize: "var(--ov-text-sm)" }}>
                <span style={{ fontFamily: "var(--ov-font-mono)" }}>{ref}</span>
                <strong>{val}</strong>
              </div>
            ))}
            {Object.keys(preview.derived).length === 0 && <span style={{ color: "var(--ov-text-muted)" }}>add a subtotal or total to preview</span>}
          </div>
        ) : (
          <div data-testid="preview-error" role="alert" style={{ color: "var(--ov-danger)", fontSize: "var(--ov-text-sm)" }}>
            {preview.error}
          </div>
        )}
      </Card>

      {!validation.ok && (
        <Card title="Issues">
          <ul role="alert" style={{ margin: 0, paddingLeft: "1.1rem", color: "var(--ov-danger)" }}>
            {validation.cyclePath && (
              <li data-testid="cycle-error">dependency cycle: {validation.cyclePath.join(" → ")}</li>
            )}
            {validation.issues.map((iss, i) => (
              <li key={i} data-testid={`issue-${iss.code ?? "err"}`}>
                {iss.refName ? `${iss.refName}: ` : ""}
                {iss.message}
              </li>
            ))}
          </ul>
        </Card>
      )}

      {distribution && (
        <div
          data-testid="distribution-status"
          role="status"
          style={{ fontSize: "var(--ov-text-sm)", color: distribution.ok ? "var(--ov-success, green)" : "var(--ov-danger)" }}
        >
          Distribution: {distribution.sum}% {distribution.ok ? "✓ (sums to 100%)" : `— ${distribution.message}`}
        </div>
      )}

      {!canEdit && <Badge tone="neutral">Read-only — you need edit permission to author formulas</Badge>}
    </div>
  );
}
