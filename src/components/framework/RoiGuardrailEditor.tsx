"use client";

/**
 * RoiGuardrailEditor (CA6) — edits the workspace ROI guardrail (min/max multiples, e.g. 3x–15x).
 * The guardrail flag it configures is INTERNAL-ONLY (never serialized to an external share
 * payload — CA9/CA4 enforce that); here it is simply the min/max the author sets. Client-side it
 * validates min ≤ max before enabling save; the persisted write goes through
 * `frameworkAuthoring.setRoiGuardrail` (server-side re-validated).
 */

import { useState } from "react";
import { Badge, Button, Card, Input } from "@/components/ui";
import type { RoiGuardrailView } from "./types";

export interface RoiGuardrailEditorProps {
  initial: RoiGuardrailView;
  canEdit?: boolean;
  /** Persist callback (wired to a server action / REST by the page). */
  onSave?: (value: RoiGuardrailView) => void | Promise<void>;
}

export function RoiGuardrailEditor({ initial, canEdit = true, onSave }: RoiGuardrailEditorProps) {
  const [minRoi, setMinRoi] = useState<string>(initial.minRoi != null ? String(initial.minRoi) : "");
  const [maxRoi, setMaxRoi] = useState<string>(initial.maxRoi != null ? String(initial.maxRoi) : "");
  const [saved, setSaved] = useState(false);

  const min = minRoi === "" ? null : Number(minRoi);
  const max = maxRoi === "" ? null : Number(maxRoi);
  const invalid =
    (min != null && (!Number.isFinite(min) || min < 0)) ||
    (max != null && (!Number.isFinite(max) || max < 0)) ||
    (min != null && max != null && min > max);
  const errorMsg = invalid ? "min must be ≥ 0 and ≤ max" : undefined;

  async function save() {
    if (invalid) return;
    await onSave?.({ minRoi: min, maxRoi: max });
    setSaved(true);
  }

  return (
    <Card title="ROI guardrail" actions={<Badge tone="neutral">min–max multiple</Badge>}>
      <div style={{ display: "grid", gap: "var(--ov-space-3)", maxWidth: 360 }}>
        <p style={{ margin: 0, color: "var(--ov-text-muted)", fontSize: "var(--ov-text-sm)" }}>
          A case whose ROI falls outside this band is flagged internally for review. This band is never shown to external viewers.
        </p>
        <Input
          label="Minimum ROI (x)"
          type="number"
          value={minRoi}
          disabled={!canEdit}
          aria-label="minimum roi"
          onChange={(e) => {
            setMinRoi(e.target.value);
            setSaved(false);
          }}
        />
        <Input
          label="Maximum ROI (x)"
          type="number"
          value={maxRoi}
          disabled={!canEdit}
          aria-label="maximum roi"
          error={errorMsg}
          onChange={(e) => {
            setMaxRoi(e.target.value);
            setSaved(false);
          }}
        />
        {canEdit && (
          <div style={{ display: "flex", gap: "var(--ov-space-2)", alignItems: "center" }}>
            <Button onClick={save} disabled={invalid}>
              Save guardrail
            </Button>
            {saved && <Badge tone="success">Saved</Badge>}
          </div>
        )}
        {!canEdit && <Badge tone="neutral">Read-only — edit permission required</Badge>}
      </div>
    </Card>
  );
}
