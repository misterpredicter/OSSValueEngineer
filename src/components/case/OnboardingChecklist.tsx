"use client";

import { useState } from "react";
import { Card, Button } from "@/components/ui";

export interface ChecklistStep {
  id: string;
  label: string;
  href: string;
  done?: boolean;
}

export interface OnboardingChecklistProps {
  steps?: readonly ChecklistStep[];
  /** Called when the user dismisses the checklist (parent may persist this). */
  onDismiss?: () => void;
}

const DEFAULT_STEPS: ChecklistStep[] = [
  { id: "explore", label: "Explore the sample case", href: "/" },
  { id: "context", label: "Add context and stream use cases", href: "/framework" },
  { id: "scenario", label: "Build a scenario", href: "/" },
  { id: "share", label: "Share a live link", href: "/" },
  { id: "present", label: "Present the case", href: "/" },
];

/**
 * OnboardingChecklist (Spec 5) — a dismissible first-run guide. Each item deep-links to the
 * relevant screen. Client island so dismissal is local; a later increment can persist dismissal
 * per user. Kept as a plain floating card so it composes into any screen.
 */
export function OnboardingChecklist({ steps = DEFAULT_STEPS, onDismiss }: OnboardingChecklistProps) {
  const [dismissed, setDismissed] = useState(false);
  if (dismissed) return null;
  const remaining = steps.filter((s) => !s.done).length;

  return (
    <Card
      title={`Get started (${steps.length - remaining}/${steps.length})`}
      actions={
        <Button
          variant="ghost"
          size="sm"
          aria-label="Dismiss onboarding checklist"
          onClick={() => {
            setDismissed(true);
            onDismiss?.();
          }}
        >
          Dismiss
        </Button>
      }
      style={{ maxWidth: 360 }}
    >
      <ol style={{ margin: 0, paddingLeft: "var(--ov-space-5)", display: "grid", gap: "var(--ov-space-2)" }}>
        {steps.map((s) => (
          <li key={s.id} style={{ color: s.done ? "var(--ov-text-muted)" : "var(--ov-text)" }}>
            <a href={s.href}>
              {s.done ? "✓ " : ""}
              {s.label}
            </a>
          </li>
        ))}
      </ol>
    </Card>
  );
}
