/**
 * frameworkService — value-framework authoring (CA3 core). One `ValueFramework` per workspace
 * (schema `workspaceId @unique`). CA6 adds richer authoring methods; the create/get/update
 * core lives here. Every mutation runs the §B.3 pipeline via the kernel.
 */

import { z } from "zod";
import { runMutation } from "./kernel";
import { getRuntime } from "./runtime";
import { can, type AuthContext } from "../auth/types";
import { ConflictError, ForbiddenError, NotFoundError } from "./errors";

export interface FrameworkRow {
  id: string;
  workspaceId: string;
  version: number;
  name: string;
}

const createSchema = z.object({
  name: z.string().min(1),
  version: z.number().int().positive().optional(),
});
export type CreateFrameworkArgs = z.infer<typeof createSchema>;

export async function createFramework(ctx: AuthContext, args: CreateFrameworkArgs) {
  return runMutation<CreateFrameworkArgs, FrameworkRow>({
    ctx,
    permission: "edit",
    action: "value_framework.create",
    auditObjectType: "ValueFramework",
    schema: createSchema,
    rawArgs: args,
    mutate: async (tx, a, rt) => {
      const existing = await tx.findFirst<FrameworkRow>("ValueFramework", ctx.workspaceId);
      if (existing) throw new ConflictError("a ValueFramework already exists for this workspace");
      const id = rt.idGen.next();
      const row = await tx.create<FrameworkRow>("ValueFramework", ctx.workspaceId, {
        id,
        name: a.name,
        version: a.version ?? 1,
      });
      return {
        result: row,
        objectId: id,
        events: [{ type: "value_framework.created", entityType: "ValueFramework", entityId: id, payload: { name: a.name } }],
      };
    },
  }) as Promise<FrameworkRow>;
}

const updateSchema = z.object({
  name: z.string().min(1).optional(),
  bumpVersion: z.boolean().optional(),
});
export type UpdateFrameworkArgs = z.infer<typeof updateSchema>;

export async function updateFramework(ctx: AuthContext, args: UpdateFrameworkArgs) {
  return runMutation<UpdateFrameworkArgs, FrameworkRow>({
    ctx,
    permission: "edit",
    action: "value_framework.update",
    auditObjectType: "ValueFramework",
    schema: updateSchema,
    rawArgs: args,
    mutate: async (tx, a) => {
      const fw = await tx.findFirst<FrameworkRow>("ValueFramework", ctx.workspaceId);
      if (!fw) throw new NotFoundError("ValueFramework");
      const data: Record<string, unknown> = {};
      if (a.name !== undefined) data.name = a.name;
      if (a.bumpVersion) data.version = fw.version + 1;
      const row = await tx.updateById<FrameworkRow>("ValueFramework", ctx.workspaceId, fw.id, data);
      return {
        result: row,
        objectId: fw.id,
        events: [{ type: "value_framework.updated", entityType: "ValueFramework", entityId: fw.id, payload: { version: row.version } }],
      };
    },
  }) as Promise<FrameworkRow>;
}

/** Read: the workspace's framework (or null). */
export async function getFramework(ctx: AuthContext): Promise<FrameworkRow | null> {
  if (!can(ctx, "view")) throw new ForbiddenError("view", "ValueFramework");
  const rt = getRuntime();
  return rt.repo.findFirst<FrameworkRow>("ValueFramework", ctx.workspaceId);
}
