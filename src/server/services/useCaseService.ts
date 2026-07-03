/**
 * useCaseService — use-case TEMPLATE authoring + the `instantiateUseCase` snapshot mechanic.
 *
 * `instantiateUseCase` deep-copies a `UseCaseTemplate` (its `Calculation`+`CalcInput`+
 * `Subtotal`+`Total`) into a new `UseCaseCard` on a `Scenario`, capturing `templateVersionRef`.
 * ASTs are byte-identical; GlobalInput links stay by-reference. Editing the template afterward
 * never touches the card (snapshot isolation, blueprint R3).
 */

import { z } from "zod";
import { runMutation } from "./kernel";
import { can, type AuthContext } from "../auth/types";
import { ForbiddenError, NotFoundError } from "./errors";
import { getRuntime } from "./runtime";
import { copyCalculations } from "./_copy";

export interface UseCaseTemplateRow {
  id: string;
  frameworkId: string;
  name: string;
  description: string | null;
  version: number;
  valueCategory: string;
  parentUseCaseId: string | null;
  isVariant: boolean;
}
interface FrameworkRow {
  id: string;
  version: number;
}
interface ScenarioRow {
  id: string;
  workspaceId: string;
  businessCaseId: string;
}
export interface UseCaseCardRow {
  id: string;
  workspaceId: string;
  scenarioId: string;
  templateUseCaseId: string;
  templateVersionRef: number;
  name: string;
  description: string | null;
  valueCategory: string;
  order: number;
}

async function loadFramework(ctx: AuthContext, tx = getRuntime().repo): Promise<FrameworkRow> {
  const fw = await tx.findFirst<FrameworkRow>("ValueFramework", ctx.workspaceId);
  if (!fw) throw new NotFoundError("ValueFramework");
  return fw;
}

const createSchema = z.object({
  name: z.string().min(1),
  valueCategory: z.enum(["cost", "revenue", "risk"]),
  description: z.string().optional(),
});
export type CreateUseCaseArgs = z.infer<typeof createSchema>;

export async function createUseCase(ctx: AuthContext, args: CreateUseCaseArgs) {
  return runMutation<CreateUseCaseArgs, UseCaseTemplateRow>({
    ctx,
    permission: "edit",
    action: "use_case.create",
    auditObjectType: "UseCaseTemplate",
    schema: createSchema,
    rawArgs: args,
    mutate: async (tx, a, rt) => {
      const fw = await loadFramework(ctx, tx);
      const id = rt.idGen.next();
      const row = await tx.createChild<UseCaseTemplateRow>("UseCaseTemplate", {
        id,
        frameworkId: fw.id,
        name: a.name,
        valueCategory: a.valueCategory,
        description: a.description ?? null,
        version: 1,
      });
      return {
        result: row,
        objectId: id,
        events: [{ type: "use_case.created", entityType: "UseCaseTemplate", entityId: id, payload: { name: a.name, valueCategory: a.valueCategory } }],
      };
    },
  }) as Promise<UseCaseTemplateRow>;
}

const updateSchema = z.object({
  useCaseId: z.string().min(1),
  name: z.string().min(1).optional(),
  description: z.string().optional(),
  valueCategory: z.enum(["cost", "revenue", "risk"]).optional(),
});
export type UpdateUseCaseArgs = z.infer<typeof updateSchema>;

export async function updateUseCase(ctx: AuthContext, args: UpdateUseCaseArgs) {
  return runMutation<UpdateUseCaseArgs, UseCaseTemplateRow>({
    ctx,
    permission: "edit",
    action: "use_case.update",
    auditObjectType: "UseCaseTemplate",
    schema: updateSchema,
    rawArgs: args,
    object: { type: "UseCaseTemplate", id: args.useCaseId },
    mutate: async (tx, a) => {
      const fw = await loadFramework(ctx, tx);
      const current = await tx.findFirstChild<UseCaseTemplateRow>("UseCaseTemplate", { id: a.useCaseId, frameworkId: fw.id });
      if (!current) throw new NotFoundError("UseCaseTemplate", a.useCaseId);
      const data: Record<string, unknown> = { version: current.version + 1 };
      if (a.name !== undefined) data.name = a.name;
      if (a.description !== undefined) data.description = a.description;
      if (a.valueCategory !== undefined) data.valueCategory = a.valueCategory;
      const row = await tx.updateChild<UseCaseTemplateRow>("UseCaseTemplate", { id: a.useCaseId }, data);
      return {
        result: row,
        objectId: a.useCaseId,
        events: [{ type: "use_case.updated", entityType: "UseCaseTemplate", entityId: a.useCaseId, payload: { version: row.version } }],
      };
    },
  }) as Promise<UseCaseTemplateRow>;
}

/** Read: templates in the workspace framework. */
export async function listUseCases(ctx: AuthContext): Promise<UseCaseTemplateRow[]> {
  if (!can(ctx, "view")) throw new ForbiddenError("view", "UseCaseTemplate");
  const rt = getRuntime();
  const fw = await rt.repo.findFirst<FrameworkRow>("ValueFramework", ctx.workspaceId);
  if (!fw) return [];
  return rt.repo.findManyChild<UseCaseTemplateRow>("UseCaseTemplate", { frameworkId: fw.id }, { orderBy: { name: "asc" } });
}

// ── the snapshot mechanic ────────────────────────────────────────────
const instantiateSchema = z.object({
  scenarioId: z.string().min(1),
  templateUseCaseId: z.string().min(1),
  order: z.number().int().min(0).optional(),
});
export type InstantiateUseCaseArgs = z.infer<typeof instantiateSchema>;

export async function instantiateUseCase(ctx: AuthContext, args: InstantiateUseCaseArgs) {
  return runMutation<InstantiateUseCaseArgs, UseCaseCardRow>({
    ctx,
    permission: "edit",
    action: "use_case.instantiate",
    auditObjectType: "UseCaseCard",
    schema: instantiateSchema,
    rawArgs: args,
    mutate: async (tx, a, rt) => {
      const scenario = await tx.findByIdOrThrow<ScenarioRow>("Scenario", ctx.workspaceId, a.scenarioId);
      const fw = await loadFramework(ctx, tx);
      const template = await tx.findFirstChild<UseCaseTemplateRow>("UseCaseTemplate", { id: a.templateUseCaseId, frameworkId: fw.id });
      if (!template) throw new NotFoundError("UseCaseTemplate", a.templateUseCaseId);

      const cardId = rt.idGen.next();
      const card = await tx.create<UseCaseCardRow>("UseCaseCard", ctx.workspaceId, {
        id: cardId,
        scenarioId: scenario.id,
        templateUseCaseId: template.id,
        templateVersionRef: template.version,
        name: template.name,
        description: template.description,
        valueCategory: template.valueCategory,
        order: a.order ?? 0,
      });

      // deep-copy the template's calc graph onto the new card (byte-identical ASTs)
      await copyCalculations(tx, ctx.workspaceId, rt, { useCaseId: template.id }, cardId, "projection");

      return {
        result: card,
        objectId: cardId,
        events: [{ type: "use_case_card.created", entityType: "UseCaseCard", entityId: cardId, payload: { scenarioId: scenario.id, templateUseCaseId: template.id, templateVersionRef: template.version } }],
      };
    },
  }) as Promise<UseCaseCardRow>;
}
