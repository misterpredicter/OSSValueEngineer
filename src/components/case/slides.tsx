import { formatMoney } from "@/lib/money";
import { StatTile } from "@/components/shared";
import { UseCaseCardView } from "./UseCaseCardView";
import { RoiHeader } from "./RoiHeader";
import type { Slide } from "./PresentDeck";
import type { CaseView, ScenarioView, ExternalCaseView, ExternalScenarioView } from "./types";

/** Slides for INTERNAL present mode: full detail, guardrail visible. */
export function internalSlides(view: CaseView, scenario: ScenarioView): Slide[] {
  const slides: Slide[] = [
    {
      id: "overview",
      title: view.name,
      content: (
        <div style={{ display: "grid", gap: "var(--ov-space-4)" }}>
          <p style={{ color: "var(--ov-text-muted)", fontSize: "var(--ov-text-lg)" }}>
            {view.dealContext.accountName ? `Value case for ${view.dealContext.accountName}` : "Value case"}
            {" · "}
            {scenario.name}
          </p>
          <RoiHeader scenario={scenario} currency={view.currency} guardrail={view.guardrail} />
        </div>
      ),
    },
  ];
  for (const card of scenario.cards) {
    slides.push({
      id: `card-${card.id}`,
      title: card.name,
      content: <UseCaseCardView card={card} currency={view.currency} />,
    });
  }
  return slides;
}

function ExternalCard({ card, currency }: { card: ExternalScenarioView["cards"][number]; currency: string }) {
  return (
    <div style={{ display: "grid", gap: "var(--ov-space-3)" }}>
      {card.description && <p style={{ color: "var(--ov-text-muted)" }}>{card.description}</p>}
      {card.totals.map((t) => (
        <div key={t.name} style={{ display: "flex", justifyContent: "space-between", fontSize: "var(--ov-text-lg)", fontWeight: 600 }}>
          <span>{t.name}</span>
          <span>{t.value == null ? "—" : formatMoney(Math.round(t.value), currency)}</span>
        </div>
      ))}
      <div style={{ fontSize: "var(--ov-text-xl)", fontWeight: 700, color: "var(--ov-accent-600)" }}>
        {card.benefitMinor == null ? "—" : formatMoney(card.benefitMinor, currency)} / year
      </div>
    </div>
  );
}

/**
 * Slides for the EXTERNAL present shell. Built from the redacted `ExternalCaseView` — there is no
 * guardrail, no investment breakdown, no input provenance available to leak. Only the primary
 * scenario is presented unless the seller enabled more.
 */
export function externalSlides(view: ExternalCaseView): Slide[] {
  const primary = view.scenarios[0];
  const slides: Slide[] = [
    {
      id: "overview",
      title: view.name,
      content: (
        <div style={{ display: "grid", gap: "var(--ov-space-4)" }}>
          {view.dealContext.accountName && (
            <p style={{ color: "var(--ov-text-muted)", fontSize: "var(--ov-text-lg)" }}>
              Prepared for {view.dealContext.accountName}
            </p>
          )}
          {primary && (
            <div style={{ display: "flex", flexWrap: "wrap", gap: "var(--ov-space-3)" }}>
              <StatTile label="Annual benefit" value={formatMoney(primary.annualBenefitMinor, view.currency)} tone="accent" />
              <StatTile label="ROI" value={primary.roiMultiple == null ? "—" : `${primary.roiMultiple.toFixed(1)}×`} />
              <StatTile label="Payback" value={primary.paybackMonths == null ? "—" : `${primary.paybackMonths} mo`} />
            </div>
          )}
        </div>
      ),
    },
  ];
  for (const card of primary?.cards ?? []) {
    slides.push({
      id: `card-${card.id}`,
      title: card.name,
      content: <ExternalCard card={card} currency={view.currency} />,
    });
  }
  return slides;
}
