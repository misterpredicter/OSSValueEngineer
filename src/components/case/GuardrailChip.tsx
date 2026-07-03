import { Badge } from "@/components/ui";

export interface GuardrailChipProps {
  /** Internal-only flag from the valuation. */
  flagged: boolean;
  roiMultiple: number | null;
  guardrail: { minRoi: number | null; maxRoi: number | null } | null;
  /**
   * When true this chip is rendered in an EXTERNAL (shared/present) surface and MUST NOT appear —
   * it returns null. The guardrail state is internal-only (blueprint R6). Callers in `/share`
   * never even pass the flag, but this is a defense-in-depth belt-and-braces guard.
   */
  external?: boolean;
}

/**
 * GuardrailIndicator (Spec 5): a yellow chip shown INTERNALLY when the case ROI falls outside the
 * admin band. Never a hard block, never shown to a buyer. Carries an icon + text label so state
 * is not encoded by color alone (accessibility). Renders nothing when in-band or external.
 */
export function GuardrailChip({ flagged, roiMultiple, guardrail, external }: GuardrailChipProps) {
  if (external) return null;
  if (!flagged) return null;
  const band =
    guardrail && (guardrail.minRoi != null || guardrail.maxRoi != null)
      ? `band ${guardrail.minRoi ?? "–"}×–${guardrail.maxRoi ?? "–"}×`
      : "guardrail";
  const roi = roiMultiple != null ? `${roiMultiple.toFixed(1)}×` : "—";
  return (
    <Badge tone="warning" title={`ROI ${roi} is outside the ${band}`} data-testid="guardrail-chip">
      <span aria-hidden>⚠</span> Outside guardrail
    </Badge>
  );
}
