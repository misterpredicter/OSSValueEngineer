"use client";

import { useMemo, useRef, useState } from "react";
import { Button, Card } from "@/components/ui";
import { RoiHeader } from "./RoiHeader";
import { UseCaseCardView } from "./UseCaseCardView";
import { ScenarioSwitcher } from "./ScenarioSwitcher";
import { ScenarioCompareTable } from "./ScenarioCompareTable";
import { InvestmentPanel } from "./InvestmentPanel";
import { ShareModal } from "./ShareModal";
import { DealContextRail } from "./DealContextRail";
import { CaseAgentPanel } from "./CaseAgentPanel";
import { PresentDeck } from "./PresentDeck";
import { internalSlides } from "./slides";
import type { CaseView } from "./types";

export interface CaseCanvasProps {
  view: CaseView;
}

type Mode = "edit" | "present";

/**
 * CaseCanvas — the single scrollable Case Canvas (Spec 5). One component, two modes: Edit and
 * Present (a toggle, not an export). Holds the active-scenario + mode client state; all numbers
 * come precomputed in the `CaseView`, so switching scenarios re-renders instantly with the
 * server-computed valuation. The ScenarioCompareTable doubles as a router: a cell click switches
 * scenario and scrolls to the chosen card.
 */
export function CaseCanvas({ view }: CaseCanvasProps) {
  const [activeId, setActiveId] = useState<string>(view.defaultScenarioId ?? view.scenarios[0]?.id ?? "");
  const [mode, setMode] = useState<Mode>("edit");
  const [shareOpen, setShareOpen] = useState(false);
  const cardRefs = useRef<Record<string, HTMLDivElement | null>>({});

  const active = useMemo(
    () => view.scenarios.find((s) => s.id === activeId) ?? view.scenarios[0],
    [view.scenarios, activeId],
  );

  function selectFromTable(scenarioId: string, cardId?: string) {
    setActiveId(scenarioId);
    if (cardId) {
      // Defer to let the newly-active scenario's cards mount before scrolling.
      requestAnimationFrame(() => {
        cardRefs.current[cardId]?.scrollIntoView({ behavior: "smooth", block: "center" });
      });
    }
  }

  if (!active) {
    return (
      <Card>
        <p>This case has no scenarios yet.</p>
      </Card>
    );
  }

  if (mode === "present") {
    return <PresentDeck title={view.name} slides={internalSlides(view, active)} onExit={() => setMode("edit")} />;
  }

  return (
    <div style={{ display: "grid", gap: "var(--ov-space-5)" }}>
      {/* Header */}
      <header
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "flex-end",
          justifyContent: "space-between",
          gap: "var(--ov-space-3)",
        }}
      >
        <div>
          <h1 style={{ margin: 0, fontSize: "var(--ov-text-2xl)" }}>{view.name}</h1>
          {view.dealContext.accountName && (
            <p style={{ margin: 0, color: "var(--ov-text-muted)" }}>{view.dealContext.accountName}</p>
          )}
        </div>
        <div style={{ display: "flex", alignItems: "flex-end", gap: "var(--ov-space-3)", flexWrap: "wrap" }}>
          <ScenarioSwitcher scenarios={view.scenarios} activeId={active.id} onChange={setActiveId} />
          <div style={{ display: "flex", gap: "var(--ov-space-2)" }}>
            <Button variant="secondary" onClick={() => setMode("present")}>
              Present
            </Button>
            <Button onClick={() => setShareOpen(true)}>Share</Button>
          </div>
        </div>
      </header>

      {/* ROI header */}
      <RoiHeader scenario={active} currency={view.currency} guardrail={view.guardrail} />

      {/* Main + rail */}
      <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) 280px", gap: "var(--ov-space-5)", alignItems: "start" }}>
        <div style={{ display: "grid", gap: "var(--ov-space-5)", minWidth: 0 }}>
          {/* Use Cases */}
          <section aria-labelledby="sec-usecases" style={{ display: "grid", gap: "var(--ov-space-3)" }}>
            <h2 id="sec-usecases" style={sectionHeading}>
              Use cases
            </h2>
            {active.cards.length === 0 ? (
              <Card>
                <p style={{ color: "var(--ov-text-muted)", margin: 0 }}>No use cases on this scenario yet.</p>
              </Card>
            ) : (
              active.cards.map((card) => (
                <div
                  key={card.id}
                  ref={(el) => {
                    cardRefs.current[card.id] = el;
                  }}
                >
                  <UseCaseCardView card={card} currency={view.currency} />
                </div>
              ))
            )}
          </section>

          {/* Scenarios */}
          {view.scenarios.length > 1 && (
            <section aria-labelledby="sec-scenarios" style={{ display: "grid", gap: "var(--ov-space-3)" }}>
              <h2 id="sec-scenarios" style={sectionHeading}>
                Scenarios
              </h2>
              <Card padded={false}>
                <ScenarioCompareTable
                  scenarios={view.scenarios}
                  activeId={active.id}
                  currency={view.currency}
                  onSelect={selectFromTable}
                />
              </Card>
            </section>
          )}

          {/* Investment */}
          <section aria-labelledby="sec-investment" style={{ display: "grid", gap: "var(--ov-space-3)" }}>
            <h2 id="sec-investment" style={sectionHeading}>
              Investment
            </h2>
            <Card>
              <InvestmentPanel fees={active.fees} currency={view.currency} contractLengthMonths={view.contractLengthMonths} />
            </Card>
          </section>
        </div>

        <div style={{ display: "grid", gap: "var(--ov-space-4)", alignContent: "start" }}>
          <DealContextRail dealContext={view.dealContext} currency={view.currency} lifecycle={view.lifecycle} />
          <CaseAgentPanel businessCaseId={view.id} />
        </div>
      </div>

      <ShareModal open={shareOpen} onClose={() => setShareOpen(false)} businessCaseId={view.id} />
    </div>
  );
}

const sectionHeading: React.CSSProperties = {
  margin: 0,
  fontSize: "var(--ov-text-lg)",
  fontWeight: 700,
};
