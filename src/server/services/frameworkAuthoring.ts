/**
 * frameworkAuthoring (CA6) — authoring EXTENSIONS for the value-framework UI, composed on top of
 * CA3's `frameworkService`/`useCaseService`/`globalInputService` (imported, never edited). Every
 * mutation runs the §B.3 pipeline through the kernel; every read runs `can()` first.
 *
 * What lives here (the surface the framework editor UI needs beyond CA3's core CRUD):
 *   - `listFrameworkUseCases`   use cases + their template calc detail for the library grid/editor
 *   - `getUseCaseDetail`        one use case with inputs/subtotals/totals + linked-global refs
 *   - `globalInputImpact`       "used by N use cases" impact preview for a GlobalInput
 *   - `getRoiGuardrail`/`setRoiGuardrail`   the ROI guardrail (min/max) editor
 *   - property tagging          create/list property categories+values, tag/untag a use case
 *
 * Self-serve gate: authoring requires the `edit` permission — there is deliberately NO admin-only
 * gate (blueprint C6: framework authoring is self-serve for anyone with `edit`).
 */

import { z } from "zod";
import { runMutation } from "./kernel";
import { getRuntime } from "./runtime";
import { can, type AuthContext } from "../auth/types";
import { ForbiddenError, InvariantError, NotFoundError } from "./errors";
// Compose CA3's framework service (imported, not modified) so the authoring surface is additive.
import { getFramework, type FrameworkRow } from "./frameworkService";

// ── shared row shapes ────────────────────────────────────────────────
interface UseCaseTemplateRow {
  id: string;
  frameworkId: string;
  name: string;
  description: string | null;
  version: number;
  valueCategory: string;
}
interface CalculationRow {
  id: string;
  useCaseId: string | null;
  name: string;
  mode: string;
}
interface CalcInputRow {
  id: string;
  calculationId: string;
  refName: string;
  displayName: string;
  type: string;
  valueNumber: number | null;
  valueMinor: number | null;
  globalInputId: string | null;
  distributionPct: number | null;
  highlighted: boolean;
}
interface DerivedRow {
  id: string;
  calculationId: string;
  name: string;
  refName: string;
  ast: unknown;
}
interface RoiGuardrailRow {
  id: string;
  workspaceId: string;
  minRoi: number | null;
  maxRoi: number | null;
}

// ── use-case listing / detail ────────────────────────────────────────

export interface UseCaseCalcDetail {
  calculationId: string | null;
  name: string | null;
  inputs: {
    id: string;
    refName: string;
    displayName: string;
    type: string;
    valueNumber: number | null;
    valueMinor: number | null;
    globalInputId: string | null;
    distributionPct: number | null;
    highlighted: boolean;
  }[];
  subtotals: { id: string; refName: string; name: string; ast: unknown }[];
  totals: { id: string; refName: string; name: string; ast: unknown }[];
}

export interface UseCaseDetail {
  id: string;
  name: string;
  description: string | null;
  valueCategory: string;
  version: number;
  propertyValueIds: string[];
  calc: UseCaseCalcDetail;
}

async function requireFramework(ctx: AuthContext): Promise<FrameworkRow> {
  const fw = await getFramework(ctx);
  if (!fw) throw new NotFoundError("ValueFramework");
  return fw;
}

async function loadCalcDetail(ctx: AuthContext, useCaseId: string): Promise<UseCaseCalcDetail> {
  const repo = getRuntime().repo;
  const calc = await repo.findFirst<CalculationRow>("Calculation", ctx.workspaceId, { useCaseId });
  if (!calc) return { calculationId: null, name: null, inputs: [], subtotals: [], totals: [] };
  const inputs = await repo.findMany<CalcInputRow>("CalcInput", ctx.workspaceId, { calculationId: calc.id }, { orderBy: { refName: "asc" } });
  const subtotals = await repo.findManyChild<DerivedRow>("Subtotal", { calculationId: calc.id }, { orderBy: { refName: "asc" } });
  const totals = await repo.findManyChild<DerivedRow>("Total", { calculationId: calc.id }, { orderBy: { refName: "asc" } });
  return {
    calculationId: calc.id,
    name: calc.name,
    inputs: inputs.map((i) => ({
      id: i.id,
      refName: i.refName,
      displayName: i.displayName,
      type: i.type,
      valueNumber: i.valueNumber,
      valueMinor: i.valueMinor,
      globalInputId: i.globalInputId,
      distributionPct: i.distributionPct,
      highlighted: i.highlighted,
    })),
    subtotals: subtotals.map((s) => ({ id: s.id, refName: s.refName, name: s.name, ast: s.ast })),
    totals: totals.map((t) => ({ id: t.id, refName: t.refName, name: t.name, ast: t.ast })),
  };
}

async function loadPropertyValueIds(ctx: AuthContext, useCaseId: string): Promise<string[]> {
  const rows = await getRuntime().repo.findManyChild<{ propertyValueId: string }>("UseCaseProperty", { useCaseId });
  return rows.map((r) => r.propertyValueId).sort();
}

/** List every use case in the workspace framework with its template calc detail + property tags. */
export async function listFrameworkUseCases(ctx: AuthContext): Promise<UseCaseDetail[]> {
  if (!can(ctx, "view")) throw new ForbiddenError("view", "UseCaseTemplate");
  const fw = await getFramework(ctx);
  if (!fw) return [];
  const repo = getRuntime().repo;
  const templates = await repo.findManyChild<UseCaseTemplateRow>("UseCaseTemplate", { frameworkId: fw.id }, { orderBy: { name: "asc" } });
  const out: UseCaseDetail[] = [];
  for (const t of templates) {
    out.push({
      id: t.id,
      name: t.name,
      description: t.description,
      valueCategory: t.valueCategory,
      version: t.version,
      propertyValueIds: await loadPropertyValueIds(ctx, t.id),
      calc: await loadCalcDetail(ctx, t.id),
    });
  }
  return out;
}

/** One use case with full calc detail (for the editor). Cross-tenant / missing id → 404. */
export async function getUseCaseDetail(ctx: AuthContext, useCaseId: string): Promise<UseCaseDetail> {
  if (!can(ctx, "view")) throw new ForbiddenError("view", "UseCaseTemplate");
  const fw = await requireFramework(ctx);
  const repo = getRuntime().repo;
  const t = await repo.findFirstChild<UseCaseTemplateRow>("UseCaseTemplate", { id: useCaseId, frameworkId: fw.id });
  if (!t) throw new NotFoundError("UseCaseTemplate", useCaseId);
  return {
    id: t.id,
    name: t.name,
    description: t.description,
    valueCategory: t.valueCategory,
    version: t.version,
    propertyValueIds: await loadPropertyValueIds(ctx, t.id),
    calc: await loadCalcDetail(ctx, t.id),
  };
}

/**
 * Server-truth ref catalog for the FormulaBuilder autocomplete on a given use case: the local
 * input + subtotal + total refNames plus workspace GlobalInput names (blueprint §B.4 order).
 */
export async function refCatalogForUseCase(
  ctx: AuthContext,
  useCaseId: string,
): Promise<{ refName: string; kind: "input" | "subtotal" | "total" | "global" }[]> {
  if (!can(ctx, "view")) throw new ForbiddenError("view", "UseCaseTemplate");
  const detail = await loadCalcDetail(ctx, useCaseId);
  const globals = await getRuntime().repo.findMany<{ name: string }>("GlobalInput", ctx.workspaceId, {}, { orderBy: { name: "asc" } });
  const out: { refName: string; kind: "input" | "subtotal" | "total" | "global" }[] = [];
  for (const i of detail.inputs) out.push({ refName: i.refName, kind: "input" });
  for (const s of detail.subtotals) out.push({ refName: s.refName, kind: "subtotal" });
  for (const t of detail.totals) out.push({ refName: t.refName, kind: "total" });
  for (const g of globals) out.push({ refName: g.name, kind: "global" });
  return out;
}

// ── global-input impact ("used by N use cases") ──────────────────────

export interface GlobalInputImpact {
  globalInputId: string;
  /** Distinct template use cases whose calc references this global input. */
  count: number;
  useCases: { id: string; name: string }[];
  /** Instantiated cards (live business cases) that reference it — informational. */
  cardCount: number;
}

/**
 * Compute the impact preview for a GlobalInput: which framework use cases reference it (by any of
 * their calc inputs' `globalInputId`), and how many live cards do too. Editing a GlobalInput
 * propagates by-reference to all of these (the one snapshot-isolation exception), so this is the
 * blast-radius the editor shows before a change.
 */
export async function globalInputImpact(ctx: AuthContext, globalInputId: string): Promise<GlobalInputImpact> {
  if (!can(ctx, "view")) throw new ForbiddenError("view", "GlobalInput");
  const repo = getRuntime().repo;
  // Confirm the global input exists in this tenant (cross-tenant/missing → 404).
  await repo.findByIdOrThrow("GlobalInput", ctx.workspaceId, globalInputId);

  const refs = await repo.findMany<{ calculationId: string }>("CalcInput", ctx.workspaceId, { globalInputId });
  const calcIds = [...new Set(refs.map((r) => r.calculationId))];

  const templateUseCaseIds = new Set<string>();
  let cardCount = 0;
  const seenCards = new Set<string>();
  for (const calcId of calcIds) {
    const calc = await repo.findById<{ useCaseId: string | null; useCaseCardId: string | null }>("Calculation", ctx.workspaceId, calcId);
    if (!calc) continue;
    if (calc.useCaseId) templateUseCaseIds.add(calc.useCaseId);
    else if (calc.useCaseCardId && !seenCards.has(calc.useCaseCardId)) {
      seenCards.add(calc.useCaseCardId);
      cardCount += 1;
    }
  }

  // UseCaseTemplate is parent-keyed (no workspaceId); the ids came from tenant-scoped
  // Calculations above, so they are already tenant-safe.
  const useCases: { id: string; name: string }[] = [];
  for (const id of templateUseCaseIds) {
    const t = await repo.findFirstChild<UseCaseTemplateRow>("UseCaseTemplate", { id });
    if (t) useCases.push({ id: t.id, name: t.name });
  }
  useCases.sort((a, b) => a.name.localeCompare(b.name));

  return { globalInputId, count: useCases.length, useCases, cardCount };
}

// ── ROI guardrail editor ─────────────────────────────────────────────

export interface RoiGuardrail {
  minRoi: number | null;
  maxRoi: number | null;
}

/** Read the workspace ROI guardrail (min/max multiples), or nulls when unset. */
export async function getRoiGuardrail(ctx: AuthContext): Promise<RoiGuardrail> {
  if (!can(ctx, "view")) throw new ForbiddenError("view", "RoiGuardrail");
  const row = await getRuntime().repo.findFirst<RoiGuardrailRow>("RoiGuardrail", ctx.workspaceId);
  return { minRoi: row?.minRoi ?? null, maxRoi: row?.maxRoi ?? null };
}

const guardrailSchema = z
  .object({
    minRoi: z.number().nonnegative().nullable().optional(),
    maxRoi: z.number().nonnegative().nullable().optional(),
  })
  .refine(
    (v) => v.minRoi == null || v.maxRoi == null || v.minRoi <= v.maxRoi,
    { message: "minRoi must be ≤ maxRoi" },
  );
export type SetRoiGuardrailArgs = z.infer<typeof guardrailSchema>;

/** Upsert the workspace ROI guardrail (one row per workspace, `workspaceId @unique`). */
export async function setRoiGuardrail(ctx: AuthContext, args: SetRoiGuardrailArgs) {
  return runMutation<SetRoiGuardrailArgs, RoiGuardrail>({
    ctx,
    permission: "edit",
    action: "roi_guardrail.set",
    auditObjectType: "RoiGuardrail",
    schema: guardrailSchema,
    rawArgs: args,
    mutate: async (tx, a, rt) => {
      const existing = await tx.findFirst<RoiGuardrailRow>("RoiGuardrail", ctx.workspaceId);
      const min = a.minRoi ?? null;
      const max = a.maxRoi ?? null;
      let id: string;
      if (existing) {
        id = existing.id;
        await tx.updateById("RoiGuardrail", ctx.workspaceId, existing.id, { minRoi: min, maxRoi: max });
      } else {
        id = rt.idGen.next();
        await tx.create("RoiGuardrail", ctx.workspaceId, { id, minRoi: min, maxRoi: max });
      }
      return {
        result: { minRoi: min, maxRoi: max },
        objectId: id,
        events: [{ type: "roi_guardrail.set", entityType: "RoiGuardrail", entityId: id, payload: { minRoi: min, maxRoi: max } }],
      };
    },
  }) as Promise<RoiGuardrail>;
}

// ── property tags (searchable/filterable grid) ───────────────────────

export interface PropertyCategoryDetail {
  id: string;
  name: string;
  values: { id: string; label: string }[];
}

/** List property categories and their values (for the grid's property filters + editor tags). */
export async function listPropertyCategories(ctx: AuthContext): Promise<PropertyCategoryDetail[]> {
  if (!can(ctx, "view")) throw new ForbiddenError("view", "PropertyCategory");
  const repo = getRuntime().repo;
  const cats = await repo.findMany<{ id: string; name: string }>("PropertyCategory", ctx.workspaceId, {}, { orderBy: { name: "asc" } });
  const out: PropertyCategoryDetail[] = [];
  for (const c of cats) {
    const values = await repo.findManyChild<{ id: string; label: string }>("PropertyValue", { categoryId: c.id }, { orderBy: { label: "asc" } });
    out.push({ id: c.id, name: c.name, values: values.map((v) => ({ id: v.id, label: v.label })) });
  }
  return out;
}

const createPropertySchema = z.object({
  category: z.string().min(1),
  label: z.string().min(1),
});
export type CreatePropertyValueArgs = z.infer<typeof createPropertySchema>;

/** Create a property value under a category (the category is found-or-created by name). */
export async function createPropertyValue(ctx: AuthContext, args: CreatePropertyValueArgs) {
  return runMutation<CreatePropertyValueArgs, { categoryId: string; propertyValueId: string }>({
    ctx,
    permission: "edit",
    action: "property_value.create",
    auditObjectType: "PropertyValue",
    schema: createPropertySchema,
    rawArgs: args,
    mutate: async (tx, a, rt) => {
      let cat = await tx.findFirst<{ id: string }>("PropertyCategory", ctx.workspaceId, { name: a.category });
      if (!cat) {
        const catId = rt.idGen.next();
        cat = await tx.create<{ id: string }>("PropertyCategory", ctx.workspaceId, { id: catId, name: a.category });
      }
      const valueId = rt.idGen.next();
      await tx.createChild("PropertyValue", { id: valueId, categoryId: cat.id, label: a.label });
      return {
        result: { categoryId: cat.id, propertyValueId: valueId },
        objectId: valueId,
        events: [{ type: "property_value.created", entityType: "PropertyValue", entityId: valueId, payload: { category: a.category, label: a.label } }],
      };
    },
  }) as Promise<{ categoryId: string; propertyValueId: string }>;
}

const tagSchema = z.object({
  useCaseId: z.string().min(1),
  propertyValueId: z.string().min(1),
});
export type TagUseCaseArgs = z.infer<typeof tagSchema>;

/** Tag a use case with a property value (join row; idempotent). */
export async function tagUseCase(ctx: AuthContext, args: TagUseCaseArgs) {
  return runMutation<TagUseCaseArgs, { useCaseId: string; propertyValueId: string }>({
    ctx,
    permission: "edit",
    action: "use_case.tag",
    auditObjectType: "UseCaseTemplate",
    schema: tagSchema,
    rawArgs: args,
    object: { type: "UseCaseTemplate", id: args.useCaseId },
    mutate: async (tx, a) => {
      const fw = await requireFramework(ctx);
      const uc = await tx.findFirstChild<{ id: string }>("UseCaseTemplate", { id: a.useCaseId, frameworkId: fw.id });
      if (!uc) throw new NotFoundError("UseCaseTemplate", a.useCaseId);
      // The property value must belong to a category in this workspace (tenant guard).
      const pv = await tx.findFirstChild<{ id: string; categoryId: string }>("PropertyValue", { id: a.propertyValueId });
      if (!pv) throw new NotFoundError("PropertyValue", a.propertyValueId);
      const cat = await tx.findById("PropertyCategory", ctx.workspaceId, pv.categoryId);
      if (!cat) throw new NotFoundError("PropertyValue", a.propertyValueId);
      await tx.upsertChild(
        "UseCaseProperty",
        { useCaseId_propertyValueId: { useCaseId: a.useCaseId, propertyValueId: a.propertyValueId } },
        { useCaseId: a.useCaseId, propertyValueId: a.propertyValueId },
        {},
      );
      return {
        result: { useCaseId: a.useCaseId, propertyValueId: a.propertyValueId },
        objectId: a.useCaseId,
        events: [{ type: "use_case.tagged", entityType: "UseCaseTemplate", entityId: a.useCaseId, payload: { propertyValueId: a.propertyValueId } }],
      };
    },
  }) as Promise<{ useCaseId: string; propertyValueId: string }>;
}

/** Remove a property tag from a use case. */
export async function untagUseCase(ctx: AuthContext, args: TagUseCaseArgs) {
  return runMutation<TagUseCaseArgs, { useCaseId: string; propertyValueId: string }>({
    ctx,
    permission: "edit",
    action: "use_case.untag",
    auditObjectType: "UseCaseTemplate",
    schema: tagSchema,
    rawArgs: args,
    object: { type: "UseCaseTemplate", id: args.useCaseId },
    mutate: async (tx, a) => {
      await tx.deleteManyChild("UseCaseProperty", { useCaseId: a.useCaseId, propertyValueId: a.propertyValueId });
      return {
        result: { useCaseId: a.useCaseId, propertyValueId: a.propertyValueId },
        objectId: a.useCaseId,
        events: [{ type: "use_case.untagged", entityType: "UseCaseTemplate", entityId: a.useCaseId, payload: { propertyValueId: a.propertyValueId } }],
      };
    },
  }) as Promise<{ useCaseId: string; propertyValueId: string }>;
}

/** Filter use cases (already loaded) to those carrying ALL of `propertyValueIds` (AND semantics). */
export function filterUseCasesByProperties(
  useCases: readonly UseCaseDetail[],
  propertyValueIds: readonly string[],
): UseCaseDetail[] {
  if (propertyValueIds.length === 0) return [...useCases];
  return useCases.filter((uc) => propertyValueIds.every((id) => uc.propertyValueIds.includes(id)));
}
