import { formatMoney } from "@/lib/money";
import { StatTile } from "@/components/shared";
import { GuardrailChip } from "./GuardrailChip";
import type { ScenarioView } from "./types";

export interface RoiHeaderProps {
  scenario: ScenarioView;
  currency: string;
  guardrail: { minRoi: number | null; maxRoi: number | null } | null;
  /** External surfaces suppress the guardrail chip. */
  external?: boolean;
}

function fmtRoi(roi: number | null): string {
  return roi == null ? "—" : `${roi.toFixed(1)}×`;
}
function fmtPayback(months: number | null): string {
  return months == null ? "—" : `${months} mo`;
}

/**
 * The live ROI / payback / annual-benefit header. Values are computed server-side by the
 * valuation engine and passed in the `ScenarioView`; this component recomputes nothing — when
 * the active scenario changes the parent passes a new `scenario` and the numbers update live.
 */
export function RoiHeader({ scenario, currency, guardrail, external }: RoiHeaderProps) {
  const v = scenario.valuation;
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: "var(--ov-space-3)" }}>
      <StatTile
        label="Annual benefit"
        value={formatMoney(v.annualBenefitMinor, currency)}
        tone="accent"
      />
      <StatTile
        label="Annual investment"
        value={external ? "—" : formatMoney(v.annualInvestmentMinor, currency)}
        hint={external ? undefined : v.oneTimeInvestmentMinor ? `+ ${formatMoney(v.oneTimeInvestmentMinor, currency)} one-time` : undefined}
      />
      <StatTile
        label="ROI"
        value={fmtRoi(v.roiMultiple)}
        tone={!external && v.guardrailFlag ? "warning" : "neutral"}
        adornment={
          <GuardrailChip
            flagged={v.guardrailFlag}
            roiMultiple={v.roiMultiple}
            guardrail={guardrail}
            external={external}
          />
        }
      />
      <StatTile label="Payback" value={fmtPayback(v.paybackMonths)} />
    </div>
  );
}
