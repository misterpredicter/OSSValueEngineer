/**
 * scenarioService — N scenarios per case (kind ∈ baseline|alternative|realization) with the
 * hard invariant: EXACTLY ONE realization scenario per business case. Realization scenarios
 * are normally opened by `realizationService.closeWon`; this service enforces the invariant
 * for any direct creation path too.
 */

import { z } from "zod";
import { runMutation } from "./kernel";
import { can, type AuthContext } from "../auth/types";
import { ForbiddenError, InvariantError } from "./errors";
import { getRuntime } from "./runtime";
import type { ScenarioRow } from "./businessCaseService";

const createSchema = z.object({
  businessCaseId: z.string().min(1),
  name: z.string().min(1),
  kind: z.enum(["baseline", "alternative", "realization"]).default("alternative"),
});
export type CreateScenarioArgs = z.infer<typeof createSchema>;

export async function createScenario(ctx: AuthContext, args: CreateScenarioArgs) {
  return runMutation<CreateScenarioArgs, ScenarioRow>({
    ctx,
    permission: "edit",
    action: "scenario.create",
    auditObjectType: "Scenario",
    schema: createSchema,
    rawArgs: args,
    object: { type: "BusinessCase", id: args.businessCaseId },
    mutate: async (tx, a, rt) => {
      await tx.findByIdOrThrow("BusinessCase", ctx.workspaceId, a.businessCaseId);
      if (a.kind === "realization") {
        const existing = await tx.findFirst<ScenarioRow>("Scenario", ctx.workspaceId, {
          businessCaseId: a.businessCaseId,
          kind: "realization",
        });
        if (existing) throw new InvariantError("a realization scenario already exists for this business case");
      }
      const id = rt.idGen.next();
      const row = await tx.create<ScenarioRow>("Scenario", ctx.workspaceId, {
        id,
        businessCaseId: a.businessCaseId,
        name: a.name,
        kind: a.kind,
        isRealization: a.kind === "realization",
      });
      return {
        result: row,
        objectId: id,
        events: [{ type: "scenario.created", entityType: "Scenario", entityId: id, payload: { businessCaseId: a.businessCaseId, kind: a.kind } }],
      };
    },
  }) as Promise<ScenarioRow>;
}

export async function listScenarios(ctx: AuthContext, businessCaseId: string): Promise<ScenarioRow[]> {
  if (!can(ctx, "view")) throw new ForbiddenError("view", "Scenario");
  const rt = getRuntime();
  await rt.repo.findByIdOrThrow("BusinessCase", ctx.workspaceId, businessCaseId);
  return rt.repo.findMany<ScenarioRow>("Scenario", ctx.workspaceId, { businessCaseId }, { orderBy: { name: "asc" } });
}

export async function getScenario(ctx: AuthContext, scenarioId: string): Promise<ScenarioRow | null> {
  if (!can(ctx, "view")) throw new ForbiddenError("view", "Scenario");
  return getRuntime().repo.findById<ScenarioRow>("Scenario", ctx.workspaceId, scenarioId);
}
