"use client";

import { useState } from "react";
import { PresentDeck } from "./PresentDeck";
import { ScenarioSwitcher } from "./ScenarioSwitcher";
import { internalSlides } from "./slides";
import type { CaseView } from "./types";

/**
 * Internal Present page wrapper (`/cases/[id]/present`). Client island so the deck's keyboard nav
 * and the scenario switcher work; `onExit` returns to the Edit canvas. Same PresentDeck the buyer
 * sees, but with internal detail (this is internal Present, not the shared view).
 */
export function CasePresent({ view, backHref }: { view: CaseView; backHref: string }) {
  const [activeId, setActiveId] = useState(view.defaultScenarioId ?? view.scenarios[0]?.id ?? "");
  const active = view.scenarios.find((s) => s.id === activeId) ?? view.scenarios[0];
  if (!active) return null;
  return (
    <div>
      <div style={{ padding: "var(--ov-space-3) var(--ov-space-5)", borderBottom: "1px solid var(--ov-border)" }}>
        <ScenarioSwitcher scenarios={view.scenarios} activeId={active.id} onChange={setActiveId} />
      </div>
      <PresentDeck
        title={view.name}
        slides={internalSlides(view, active)}
        onExit={() => {
          if (typeof window !== "undefined") window.location.href = backHref;
        }}
      />
    </div>
  );
}
