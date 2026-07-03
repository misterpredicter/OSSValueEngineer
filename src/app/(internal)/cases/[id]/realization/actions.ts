"use server";

/**
 * Server actions for the realization canvas (CA7). Each action rebuilds the AuthContext
 * server-side (never trusting the client), calls the CA3/CA7 service layer — which enforces
 * `can()`, tenancy, and audit — then revalidates the affected paths so the roll-up refreshes.
 *
 * These are thin adapters: no business logic lives here. Mutations flow through the same service
 * kernel as REST/MCP, so the value summary is recomputed by the DomainEvent handler on the next
 * outbox sweep; the actions also call `recomputeValueSummary` inline so the UI reflects the change
 * immediately without waiting for the sweep.
 */

import { revalidatePath } from "next/cache";
import { getUiContext } from "@/components/realization/context";
import { convertCalculationToTracking } from "@/server/services/calculationService";
import { recordMeasurement, recordMeasurementsBulk, parseMeasurementCsv } from "@/server/services/measurementService";
import { createMilestone, completeMilestone } from "@/server/services/realizationService";
import { recomputeValueSummary } from "@/server/services/valueSummaryService";
import type { AuthContext } from "@/server/auth/types";

async function requireCtx(): Promise<AuthContext> {
  const ctx = await getUiContext();
  if (!ctx) throw new Error("not authenticated");
  return ctx;
}

function refresh(caseId: string): void {
  revalidatePath(`/cases/${caseId}/realization`);
  revalidatePath(`/realization`);
}

/** Convert a projection calc to tracking (one-way). `improvementInputRefName` optional. */
export async function convertCalcAction(input: {
  caseId: string;
  scenarioId: string;
  calculationId: string;
  improvementInputRefName?: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const ctx = await requireCtx();
  try {
    await convertCalculationToTracking(ctx, {
      calculationId: input.calculationId,
      improvementInputRefName: input.improvementInputRefName,
    });
    await recomputeValueSummary(ctx, { scenarioId: input.scenarioId });
    refresh(input.caseId);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "conversion failed" };
  }
}

/** Record (or overwrite) one monthly measurement, then recompute the summary. */
export async function recordMeasurementAction(input: {
  caseId: string;
  scenarioId: string;
  calcInputId: string;
  month: string;
  value: number;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const ctx = await requireCtx();
  try {
    await recordMeasurement(ctx, { calcInputId: input.calcInputId, month: input.month, value: input.value });
    await recomputeValueSummary(ctx, { scenarioId: input.scenarioId });
    refresh(input.caseId);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "record failed" };
  }
}

/** Import a CSV body (`calcInputId,month,value`) of measurements in one transaction. */
export async function importCsvAction(input: {
  caseId: string;
  scenarioId: string;
  csv: string;
}): Promise<{ ok: true; applied: number } | { ok: false; error: string }> {
  const ctx = await requireCtx();
  try {
    const rows = parseMeasurementCsv(input.csv);
    const res = await recordMeasurementsBulk(ctx, { rows });
    await recomputeValueSummary(ctx, { scenarioId: input.scenarioId });
    refresh(input.caseId);
    return { ok: true, applied: res.applied };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "import failed" };
  }
}

/** Add a milestone (global or use-case scoped). */
export async function createMilestoneAction(input: {
  caseId: string;
  scenarioId: string;
  name: string;
  scope: "global" | "use_case";
  startMonth: string;
  plannedEndMonth: string;
  useCaseCardIds?: string[];
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const ctx = await requireCtx();
  try {
    await createMilestone(ctx, {
      scenarioId: input.scenarioId,
      name: input.name,
      scope: input.scope,
      startMonth: input.startMonth,
      plannedEndMonth: input.plannedEndMonth,
      useCaseCardIds: input.useCaseCardIds ?? [],
    });
    refresh(input.caseId);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "create failed" };
  }
}

/** Toggle a milestone complete: pass a month to complete, `null` to re-open. */
export async function toggleMilestoneAction(input: {
  caseId: string;
  milestoneId: string;
  endMonth: string | null;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const ctx = await requireCtx();
  try {
    await completeMilestone(ctx, { milestoneId: input.milestoneId, endMonth: input.endMonth });
    refresh(input.caseId);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "update failed" };
  }
}
