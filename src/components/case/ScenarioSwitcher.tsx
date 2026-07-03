"use client";

import { Select } from "@/components/ui";
import type { ScenarioView } from "./types";

export interface ScenarioSwitcherProps {
  scenarios: readonly ScenarioView[];
  activeId: string;
  onChange: (scenarioId: string) => void;
}

/**
 * ScenarioSwitcher — the header dropdown selecting the active scenario (Spec 5). Pairs with the
 * ScenarioCompareTable, which is the other way to switch. Realization scenarios are labelled so
 * the seller knows they are looking at actuals, not the projection.
 */
export function ScenarioSwitcher({ scenarios, activeId, onChange }: ScenarioSwitcherProps) {
  return (
    <Select
      label="Scenario"
      value={activeId}
      onChange={(e) => onChange(e.target.value)}
      options={scenarios.map((s) => ({
        value: s.id,
        label: s.isRealization ? `${s.name} (realization)` : s.name,
      }))}
    />
  );
}
