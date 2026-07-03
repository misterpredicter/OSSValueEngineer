/**
 * Server-side data loading for the framework pages (CA6). Resolves the request to an
 * `AuthContext` at the page boundary (CA2's `buildAuthContext`) and maps service read-models into
 * the plain view shapes the client components consume. No client component imports this module.
 */

import { headers } from "next/headers";
import { buildAuthContext } from "@/server/auth/context";
import { createDefaultTenantRepo } from "@/server/db/tenantRepo";
import { systemClock } from "@/lib/clock";
import { getFramework } from "@/server/services/frameworkService";
import { listGlobalInputs } from "@/server/services/globalInputService";
import {
  getRoiGuardrail,
  getUseCaseDetail,
  globalInputImpact,
  listFrameworkUseCases,
  listPropertyCategories,
  type UseCaseDetail,
} from "@/server/services/frameworkAuthoring";
import { render as renderAst } from "@/server/formula";
import type { AstNode } from "@/server/formula";
import { can, type AuthContext } from "@/server/auth/types";
import type {
  DerivedRowDraft,
  GlobalRef,
  InputRowDraft,
  InputType,
} from "@/components/formula";
import type { GlobalInputView, PropertyCategoryView, RoiGuardrailView, UseCaseView } from "@/components/framework";

/** Resolve the current request to an AuthContext, or null when anonymous. */
export async function currentContext(): Promise<AuthContext | null> {
  const h = await headers();
  const req = new Request("http://internal/framework", { headers: new Headers(h) });
  return buildAuthContext(req, "ui", { repo: createDefaultTenantRepo(), clock: systemClock });
}

export interface LibraryData {
  frameworkName: string;
  useCases: UseCaseView[];
  propertyCategories: PropertyCategoryView[];
  canEdit: boolean;
}

function toUseCaseView(uc: UseCaseDetail): UseCaseView {
  return {
    id: uc.id,
    name: uc.name,
    description: uc.description,
    valueCategory: uc.valueCategory,
    version: uc.version,
    propertyValueIds: uc.propertyValueIds,
    inputCount: uc.calc.inputs.length,
    totalCount: uc.calc.totals.length,
  };
}

export async function loadLibrary(ctx: AuthContext): Promise<LibraryData> {
  const fw = await getFramework(ctx);
  const useCases = await listFrameworkUseCases(ctx);
  const cats = await listPropertyCategories(ctx);
  return {
    frameworkName: fw?.name ?? "Value framework",
    useCases: useCases.map(toUseCaseView),
    propertyCategories: cats,
    canEdit: can(ctx, "edit"),
  };
}

export interface EditorData {
  useCase: UseCaseView;
  builderInputs: InputRowDraft[];
  builderSubtotals: DerivedRowDraft[];
  builderTotals: DerivedRowDraft[];
  globals: GlobalRef[];
  propertyCategories: PropertyCategoryView[];
  canEdit: boolean;
}

export async function loadEditor(ctx: AuthContext, useCaseId: string): Promise<EditorData> {
  const detail = await getUseCaseDetail(ctx, useCaseId);
  const globalRows = await listGlobalInputs(ctx);

  const globals: GlobalRef[] = globalRows.map((g) => ({
    name: g.name,
    value: g.type === "Currency" ? g.valueMinor ?? undefined : g.valueNumber ?? undefined,
  }));

  const builderInputs: InputRowDraft[] = detail.calc.inputs.map((i) => ({
    refName: i.refName,
    displayName: i.displayName,
    type: i.type as InputType,
    sampleValue: i.type === "Currency" ? i.valueMinor ?? undefined : i.valueNumber ?? undefined,
    globalInputId: i.globalInputId,
    distributionPct: i.distributionPct,
  }));
  const builderSubtotals: DerivedRowDraft[] = detail.calc.subtotals.map((s) => ({
    refName: s.refName,
    name: s.name,
    source: renderAst(s.ast as AstNode),
  }));
  const builderTotals: DerivedRowDraft[] = detail.calc.totals.map((t) => ({
    refName: t.refName,
    name: t.name,
    source: renderAst(t.ast as AstNode),
  }));

  return {
    useCase: toUseCaseView(detail),
    builderInputs,
    builderSubtotals,
    builderTotals,
    globals,
    propertyCategories: await listPropertyCategories(ctx),
    canEdit: can(ctx, "edit"),
  };
}

export async function loadGlobalInputs(ctx: AuthContext): Promise<GlobalInputView[]> {
  const rows = await listGlobalInputs(ctx);
  const out: GlobalInputView[] = [];
  for (const g of rows) {
    const impact = await globalInputImpact(ctx, g.id);
    out.push({
      id: g.id,
      name: g.name,
      type: g.type,
      valueNumber: g.valueNumber,
      valueMinor: g.valueMinor,
      isBenchmark: g.isBenchmark,
      impact: { count: impact.count, cardCount: impact.cardCount, useCases: impact.useCases },
    });
  }
  return out;
}

export async function loadGuardrail(ctx: AuthContext): Promise<RoiGuardrailView> {
  return getRoiGuardrail(ctx);
}
