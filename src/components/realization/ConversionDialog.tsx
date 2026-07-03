"use client";

/**
 * ConversionDialog (CA7) — the one-way estimate→actual gate. Converting a card's calculation is
 * irreversible: the projected driver input is frozen as an immutable baseline and a new
 * ImprovementMetric row is created that measurements attach to. The dialog spells out exactly what
 * changes (the input renames, the frozen baseline, the mode flip) before the user commits, and
 * surfaces the service-layer rejection if the calc is already converted.
 */

import { useState, useTransition } from "react";
import { Modal, Button, Badge } from "@/components/ui";
import { convertCalcAction } from "@/app/(internal)/cases/[id]/realization/actions";

export interface ConversionDialogProps {
  open: boolean;
  onClose: () => void;
  caseId: string;
  scenarioId: string;
  calculationId: string;
  calcName: string;
  /** The projected input that becomes the frozen baseline (usually the highlighted driver). */
  driverName: string;
}

export function ConversionDialog({ open, onClose, caseId, scenarioId, calculationId, calcName, driverName }: ConversionDialogProps) {
  const [isPending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function confirm() {
    setError(null);
    start(async () => {
      const res = await convertCalcAction({ caseId, scenarioId, calculationId });
      if (res.ok) onClose();
      else setError(res.error);
    });
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={
        <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
          Convert to tracking <Badge tone="warning">one-way</Badge>
        </span>
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={isPending}>
            Cancel
          </Button>
          <Button variant="primary" onClick={confirm} disabled={isPending}>
            {isPending ? "Converting…" : "Convert calculation"}
          </Button>
        </>
      }
    >
      <div style={{ display: "flex", flexDirection: "column", gap: "var(--ov-space-3)", fontSize: "var(--ov-text-sm)" }}>
        <p>
          Converting <strong>{calcName}</strong> switches it from an estimate to a tracked actual. This cannot be undone.
        </p>
        <ul style={{ margin: 0, paddingLeft: "1.2em", display: "flex", flexDirection: "column", gap: 6 }}>
          <li>
            <strong>{driverName}</strong> is frozen as an immutable <em>baseline</em> — its projected value is kept for variance.
          </li>
          <li>
            A new <em>{driverName} (actual)</em> improvement metric is created; your monthly measurements attach to it.
          </li>
          <li>The calculation switches to <strong>tracking</strong> mode and the value summary starts comparing realized vs. estimated.</li>
        </ul>
        {error && (
          <div role="alert" style={{ color: "var(--ov-danger)", fontWeight: 600 }}>
            {error}
          </div>
        )}
      </div>
    </Modal>
  );
}
