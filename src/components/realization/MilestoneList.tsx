"use client";

/**
 * MilestoneList (CA7) — planned-vs-actual delivery milestones, grouped global-then-use-case
 * (Spec 5 U15). Each row shows the planned window and, once complete, the actual end month with an
 * on-time / late indicator. A checkbox toggles completion (defaults the actual to the planned end
 * month) or re-opens it.
 */

import { useTransition } from "react";
import { Badge } from "@/components/ui";
import { compareMonth } from "@/lib/dates";
import { toggleMilestoneAction } from "@/app/(internal)/cases/[id]/realization/actions";

export interface MilestoneItem {
  id: string;
  name: string;
  startMonth: string;
  plannedEndMonth: string;
  endMonth: string | null;
}
export interface MilestoneListProps {
  caseId: string;
  global: MilestoneItem[];
  useCase: MilestoneItem[];
}

export function MilestoneList({ caseId, global, useCase }: MilestoneListProps) {
  if (global.length === 0 && useCase.length === 0) {
    return <p style={{ color: "var(--ov-neutral-600)", fontSize: "var(--ov-text-sm)" }}>No milestones yet.</p>;
  }
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "var(--ov-space-4)" }}>
      {global.length > 0 && <Group title="Rollout" caseId={caseId} items={global} />}
      {useCase.length > 0 && <Group title="Use cases" caseId={caseId} items={useCase} />}
    </div>
  );
}

function Group({ title, caseId, items }: { title: string; caseId: string; items: MilestoneItem[] }) {
  return (
    <div>
      <div style={{ fontSize: "var(--ov-text-xs)", fontWeight: 700, color: "var(--ov-neutral-600)", textTransform: "uppercase", letterSpacing: "0.04em", marginBottom: 6 }}>{title}</div>
      <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 4 }}>
        {items.map((m) => (
          <MilestoneRow key={m.id} caseId={caseId} item={m} />
        ))}
      </ul>
    </div>
  );
}

function MilestoneRow({ caseId, item }: { caseId: string; item: MilestoneItem }) {
  const [isPending, start] = useTransition();
  const complete = item.endMonth !== null;
  const late = complete && compareMonth(item.endMonth!, item.plannedEndMonth) > 0;

  function toggle() {
    start(async () => {
      await toggleMilestoneAction({ caseId, milestoneId: item.id, endMonth: complete ? null : item.plannedEndMonth });
    });
  }

  return (
    <li style={{ display: "flex", alignItems: "center", gap: 10, padding: "6px 0", borderBottom: "1px solid var(--ov-border)" }}>
      <input type="checkbox" checked={complete} disabled={isPending} onChange={toggle} aria-label={`Complete ${item.name}`} />
      <div style={{ flex: 1 }}>
        <div style={{ fontWeight: 600, fontSize: "var(--ov-text-sm)", textDecoration: complete ? "none" : "none" }}>{item.name}</div>
        <div style={{ fontSize: "var(--ov-text-xs)", color: "var(--ov-neutral-600)" }}>
          {item.startMonth} → planned {item.plannedEndMonth}
          {complete ? ` · actual ${item.endMonth}` : ""}
        </div>
      </div>
      {complete ? (
        <Badge tone={late ? "warning" : "success"}>{late ? "late" : "on time"}</Badge>
      ) : (
        <Badge tone="neutral">planned</Badge>
      )}
    </li>
  );
}
