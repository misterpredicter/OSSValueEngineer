/**
 * globalInputService — shared workspace benchmarks. GlobalInputs are the ONE by-reference
 * exception to snapshot isolation: a `CalcInput.globalInputId` points at a GlobalInput, so
 * editing the GlobalInput propagates to every referencing instance at evaluation time (no
 * copy is stored). `linkInputToGlobal` establishes that link.
 */

import { z } from "zod";
import { runMutation } from "./kernel";
import { can, type AuthContext } from "../auth/types";
import { ForbiddenError, NotFoundError } from "./errors";
import { getRuntime } from "./runtime";

export interface GlobalInputRow {
  id: string;
  workspaceId: string;
  name: string;
  type: string;
  valueNumber: number | null;
  valueMinor: number | null;
  isBenchmark: boolean;
  sourceUrl: string | null;
  sampleSize: number | null;
}

const createSchema = z.object({
  name: z.string().min(1),
  type: z.enum(["Number", "Currency", "Percentage", "Duration", "Text"]),
  valueNumber: z.number().optional(),
  valueMinor: z.number().int().optional(),
  isBenchmark: z.boolean().optional(),
  sourceUrl: z.string().url().optional(),
  sampleSize: z.number().int().positive().optional(),
});
export type CreateGlobalInputArgs = z.infer<typeof createSchema>;

export async function createGlobalInput(ctx: AuthContext, args: CreateGlobalInputArgs) {
  return runMutation<CreateGlobalInputArgs, GlobalInputRow>({
    ctx,
    permission: "edit",
    action: "global_input.create",
    auditObjectType: "GlobalInput",
    schema: createSchema,
    rawArgs: args,
    mutate: async (tx, a, rt) => {
      const id = rt.idGen.next();
      const row = await tx.create<GlobalInputRow>("GlobalInput", ctx.workspaceId, {
        id,
        name: a.name,
        type: a.type,
        valueNumber: a.valueNumber ?? null,
        valueMinor: a.valueMinor ?? null,
        isBenchmark: a.isBenchmark ?? false,
        sourceUrl: a.sourceUrl ?? null,
        sampleSize: a.sampleSize ?? null,
      });
      return {
        result: row,
        objectId: id,
        events: [{ type: "global_input.created", entityType: "GlobalInput", entityId: id, payload: { name: a.name } }],
      };
    },
  }) as Promise<GlobalInputRow>;
}

const updateSchema = z.object({
  globalInputId: z.string().min(1),
  name: z.string().min(1).optional(),
  valueNumber: z.number().optional(),
  valueMinor: z.number().int().optional(),
  sourceUrl: z.string().url().optional(),
  sampleSize: z.number().int().positive().optional(),
});
export type UpdateGlobalInputArgs = z.infer<typeof updateSchema>;

export async function updateGlobalInput(ctx: AuthContext, args: UpdateGlobalInputArgs) {
  return runMutation<UpdateGlobalInputArgs, GlobalInputRow>({
    ctx,
    permission: "edit",
    action: "global_input.update",
    auditObjectType: "GlobalInput",
    schema: updateSchema,
    rawArgs: args,
    object: { type: "GlobalInput", id: args.globalInputId },
    mutate: async (tx, a) => {
      const data: Record<string, unknown> = {};
      if (a.name !== undefined) data.name = a.name;
      if (a.valueNumber !== undefined) data.valueNumber = a.valueNumber;
      if (a.valueMinor !== undefined) data.valueMinor = a.valueMinor;
      if (a.sourceUrl !== undefined) data.sourceUrl = a.sourceUrl;
      if (a.sampleSize !== undefined) data.sampleSize = a.sampleSize;
      const row = await tx.updateById<GlobalInputRow>("GlobalInput", ctx.workspaceId, a.globalInputId, data);
      return {
        result: row,
        objectId: a.globalInputId,
        events: [{ type: "global_input.updated", entityType: "GlobalInput", entityId: a.globalInputId, payload: {} }],
      };
    },
  }) as Promise<GlobalInputRow>;
}

const linkSchema = z.object({
  calcInputId: z.string().min(1),
  globalInputId: z.string().min(1),
});
export type LinkInputArgs = z.infer<typeof linkSchema>;

/** Point a CalcInput at a GlobalInput (by-reference link). */
export async function linkInputToGlobal(ctx: AuthContext, args: LinkInputArgs) {
  return runMutation<LinkInputArgs, { calcInputId: string; globalInputId: string }>({
    ctx,
    permission: "edit",
    action: "calc_input.link_global",
    auditObjectType: "CalcInput",
    schema: linkSchema,
    rawArgs: args,
    object: { type: "CalcInput", id: args.calcInputId },
    mutate: async (tx, a) => {
      // verify both belong to the workspace before linking
      await tx.findByIdOrThrow("CalcInput", ctx.workspaceId, a.calcInputId);
      await tx.findByIdOrThrow("GlobalInput", ctx.workspaceId, a.globalInputId);
      await tx.updateById("CalcInput", ctx.workspaceId, a.calcInputId, { globalInputId: a.globalInputId });
      return {
        result: { calcInputId: a.calcInputId, globalInputId: a.globalInputId },
        objectId: a.calcInputId,
        events: [{ type: "calc_input.linked_global", entityType: "CalcInput", entityId: a.calcInputId, payload: { globalInputId: a.globalInputId } }],
      };
    },
  }) as Promise<{ calcInputId: string; globalInputId: string }>;
}

export async function listGlobalInputs(ctx: AuthContext): Promise<GlobalInputRow[]> {
  if (!can(ctx, "view")) throw new ForbiddenError("view", "GlobalInput");
  return getRuntime().repo.findMany<GlobalInputRow>("GlobalInput", ctx.workspaceId, {}, { orderBy: { name: "asc" } });
}

/**
 * Resolve the effective numeric value a CalcInput would see for its linked GlobalInput. This
 * demonstrates by-reference propagation (edit the GlobalInput → this returns the new value);
 * the full evaluator lives in CA4. Returns null if the input has no global link.
 */
export async function resolveLinkedGlobalValue(ctx: AuthContext, calcInputId: string): Promise<number | null> {
  if (!can(ctx, "view")) throw new ForbiddenError("view", "CalcInput");
  const rt = getRuntime();
  const input = await rt.repo.findById<{ globalInputId: string | null; type: string }>("CalcInput", ctx.workspaceId, calcInputId);
  if (!input) throw new NotFoundError("CalcInput", calcInputId);
  if (!input.globalInputId) return null;
  const gi = await rt.repo.findById<GlobalInputRow>("GlobalInput", ctx.workspaceId, input.globalInputId);
  if (!gi) return null;
  return gi.type === "Currency" ? gi.valueMinor : gi.valueNumber;
}
