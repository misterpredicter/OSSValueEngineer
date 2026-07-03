/**
 * Deep-copy of a Calculation graph (Calculation + CalcInput + Subtotal + Total) onto a new
 * UseCaseCard. This is the load-bearing snapshot mechanic (blueprint §A.1.3, R3):
 *
 *  - ASTs are copied BYTE-IDENTICAL (Subtotal/Total `ast` Json cloned verbatim). Refs in an
 *    AST are `refName`-based and stable, so no AST rewriting is needed on copy.
 *  - `GlobalInput` links are preserved BY REFERENCE (`globalInputId` copied, not the value) —
 *    the single by-reference exception to snapshot isolation.
 *  - `linkedFromSubtotalId` (a by-id edge) IS remapped to the newly-created subtotal id.
 *  - Every new row gets a deterministic id from the injected `idGen`.
 *
 * Used by `instantiateUseCase` (source = template calc) and realization cloning (source =
 * instance calc). Runs inside the caller's transaction.
 */

import type { TenantRepo } from "../db/tenantRepo";
import type { ServiceRuntime } from "./runtime";

interface CalcRow {
  id: string;
  name: string;
  mode: string;
}
interface InputRow {
  id: string;
  refName: string;
  displayName: string;
  type: string;
  unit: string | null;
  defaultValue: number | null;
  presetsJson: unknown;
  highlighted: boolean;
  category: string | null;
  valueNumber: number | null;
  valueMinor: number | null;
  valueMode: string;
  locked: boolean;
  globalInputId: string | null;
  linkedFromSubtotalId: string | null;
  distributionPct: number | null;
  source: string | null;
  assumption: boolean;
  projectionSnapshotJson: unknown;
}
interface SubtotalRow {
  id: string;
  name: string;
  refName: string;
  ast: unknown;
  isPrimary: boolean;
}
interface TotalRow {
  id: string;
  name: string;
  refName: string;
  ast: unknown;
  shownOnCard: boolean;
}

/**
 * Copy every Calculation attached to `sourceOwner` onto `newCardId`. `sourceOwner` is either
 * `{ useCaseId }` (template) or `{ useCaseCardId }` (instance). Returns the created calc ids.
 */
export async function copyCalculations(
  tx: TenantRepo,
  workspaceId: string,
  rt: ServiceRuntime,
  sourceOwner: { useCaseId?: string; useCaseCardId?: string },
  newCardId: string,
  mode = "projection",
): Promise<string[]> {
  const where: Record<string, unknown> = {};
  if (sourceOwner.useCaseId) where.useCaseId = sourceOwner.useCaseId;
  if (sourceOwner.useCaseCardId) where.useCaseCardId = sourceOwner.useCaseCardId;

  const sourceCalcs = await tx.findMany<CalcRow>("Calculation", workspaceId, where);
  const newCalcIds: string[] = [];

  for (const calc of sourceCalcs) {
    const inputs = await tx.findMany<InputRow>("CalcInput", workspaceId, { calculationId: calc.id });
    const subtotals = await tx.findManyChild<SubtotalRow>("Subtotal", { calculationId: calc.id });
    const totals = await tx.findManyChild<TotalRow>("Total", { calculationId: calc.id });

    const newCalcId = rt.idGen.next();
    await tx.create("Calculation", workspaceId, {
      id: newCalcId,
      useCaseCardId: newCardId,
      name: calc.name,
      mode,
    });
    newCalcIds.push(newCalcId);

    // Subtotals first so inputs can remap linkedFromSubtotalId to the new ids.
    const subtotalIdMap = new Map<string, string>();
    for (const st of subtotals) {
      const newId = rt.idGen.next();
      subtotalIdMap.set(st.id, newId);
      await tx.createChild("Subtotal", {
        id: newId,
        calculationId: newCalcId,
        name: st.name,
        refName: st.refName,
        ast: st.ast, // byte-identical clone
        isPrimary: st.isPrimary,
      });
    }

    for (const tt of totals) {
      await tx.createChild("Total", {
        id: rt.idGen.next(),
        calculationId: newCalcId,
        name: tt.name,
        refName: tt.refName,
        ast: tt.ast, // byte-identical clone
        shownOnCard: tt.shownOnCard,
      });
    }

    for (const inp of inputs) {
      await tx.create("CalcInput", workspaceId, {
        id: rt.idGen.next(),
        calculationId: newCalcId,
        refName: inp.refName,
        displayName: inp.displayName,
        type: inp.type,
        unit: inp.unit,
        defaultValue: inp.defaultValue,
        presetsJson: inp.presetsJson ?? undefined,
        highlighted: inp.highlighted,
        category: inp.category,
        valueNumber: inp.valueNumber,
        valueMinor: inp.valueMinor,
        valueMode: inp.valueMode,
        locked: inp.locked,
        globalInputId: inp.globalInputId, // preserved BY REFERENCE
        linkedFromSubtotalId: inp.linkedFromSubtotalId
          ? subtotalIdMap.get(inp.linkedFromSubtotalId) ?? inp.linkedFromSubtotalId
          : null,
        distributionPct: inp.distributionPct,
        source: inp.source,
        assumption: inp.assumption,
        projectionSnapshotJson: inp.projectionSnapshotJson ?? undefined,
      });
    }
  }

  return newCalcIds;
}
