/**
 * businessCaseService — create a business case (from an opportunity or standalone) and drive
 * its lifecycle through the blueprint state machine. Creating a case also opens its first
 * `baseline` scenario so the builder has a canvas immediately.
 */

import { z } from "zod";
import { runMutation } from "./kernel";
import { can, type AuthContext } from "../auth/types";
import { ConflictError, ForbiddenError, InvariantError, NotFoundError } from "./errors";
import { getRuntime } from "./runtime";

export type Lifecycle =
  | "draft"
  | "editing"
  | "saved"
  | "shared"
  | "closed_won"
  | "realization_active"
  | "renewal"
  | "closed_lost"
  | "archived";

/** Allowed lifecycle transitions (blueprint §A.2 C8 / Spec 2 §9). */
const TRANSITIONS: Record<Lifecycle, Lifecycle[]> = {
  draft: ["editing", "saved", "closed_lost", "archived"],
  editing: ["saved", "draft", "closed_lost", "archived"],
  saved: ["editing", "shared", "closed_won", "closed_lost", "archived"],
  shared: ["saved", "editing", "closed_won", "closed_lost", "archived"],
  closed_won: ["realization_active", "renewal", "archived"],
  realization_active: ["renewal", "archived"],
  renewal: ["realization_active", "closed_lost", "archived"],
  closed_lost: ["draft", "archived"],
  archived: [],
};

export function canTransition(from: Lifecycle, to: Lifecycle): boolean {
  return TRANSITIONS[from]?.includes(to) ?? false;
}

export interface BusinessCaseRow {
  id: string;
  workspaceId: string;
  opportunityId: string | null;
  name: string;
  ownerUserId: string;
  currency: string;
  contractLengthMonths: number;
  frameworkVersionRef: number;
  lifecycle: Lifecycle;
  levelOfDetail: string;
}
export interface ScenarioRow {
  id: string;
  workspaceId: string;
  businessCaseId: string;
  name: string;
  kind: string;
  isRealization: boolean;
}
interface FrameworkRow {
  id: string;
  version: number;
}
interface OpportunityRow {
  id: string;
  currency: string;
}

const createSchema = z.object({
  name: z.string().min(1),
  ownerUserId: z.string().min(1),
  opportunityId: z.string().min(1).optional(),
  currency: z.string().length(3).optional(),
  contractLengthMonths: z.number().int().positive().optional(),
  levelOfDetail: z.enum(["LOW", "MEDIUM", "HIGH"]).optional(),
});
export type CreateBusinessCaseArgs = z.infer<typeof createSchema>;

export interface CreateBusinessCaseResult {
  businessCase: BusinessCaseRow;
  baselineScenario: ScenarioRow;
}

export async function createBusinessCase(ctx: AuthContext, args: CreateBusinessCaseArgs) {
  return runMutation<CreateBusinessCaseArgs, CreateBusinessCaseResult>({
    ctx,
    permission: "edit",
    action: "business_case.create",
    auditObjectType: "BusinessCase",
    schema: createSchema,
    rawArgs: args,
    mutate: async (tx, a, rt) => {
      const fw = await tx.findFirst<FrameworkRow>("ValueFramework", ctx.workspaceId);
      const frameworkVersionRef = fw?.version ?? 1;

      let currency = a.currency ?? "USD";
      if (a.opportunityId) {
        const opp = await tx.findById<OpportunityRow>("Opportunity", ctx.workspaceId, a.opportunityId);
        if (!opp) throw new NotFoundError("Opportunity", a.opportunityId);
        const linked = await tx.findFirst<BusinessCaseRow>("BusinessCase", ctx.workspaceId, { opportunityId: a.opportunityId });
        if (linked) throw new ConflictError(`opportunity ${a.opportunityId} already has a business case`);
        if (!a.currency) currency = opp.currency;
      }

      const bcId = rt.idGen.next();
      const bc = await tx.create<BusinessCaseRow>("BusinessCase", ctx.workspaceId, {
        id: bcId,
        opportunityId: a.opportunityId ?? null,
        name: a.name,
        ownerUserId: a.ownerUserId,
        currency,
        contractLengthMonths: a.contractLengthMonths ?? 12,
        frameworkVersionRef,
        lifecycle: "draft",
        levelOfDetail: a.levelOfDetail ?? "LOW",
      });

      const scenarioId = rt.idGen.next();
      const scenario = await tx.create<ScenarioRow>("Scenario", ctx.workspaceId, {
        id: scenarioId,
        businessCaseId: bcId,
        name: "Baseline",
        kind: "baseline",
        isRealization: false,
      });

      return {
        result: { businessCase: bc, baselineScenario: scenario },
        objectId: bcId,
        events: [
          { type: "business_case.created", entityType: "BusinessCase", entityId: bcId, payload: { opportunityId: a.opportunityId ?? null } },
          { type: "scenario.created", entityType: "Scenario", entityId: scenarioId, payload: { businessCaseId: bcId, kind: "baseline" } },
        ],
      };
    },
  }) as Promise<CreateBusinessCaseResult>;
}

const transitionSchema = z.object({
  businessCaseId: z.string().min(1),
  to: z.enum(["draft", "editing", "saved", "shared", "closed_won", "realization_active", "renewal", "closed_lost", "archived"]),
});
export type TransitionArgs = z.infer<typeof transitionSchema>;

export async function transitionLifecycle(ctx: AuthContext, args: TransitionArgs) {
  return runMutation<TransitionArgs, BusinessCaseRow>({
    ctx,
    permission: "edit",
    action: "business_case.transition",
    auditObjectType: "BusinessCase",
    schema: transitionSchema,
    rawArgs: args,
    object: { type: "BusinessCase", id: args.businessCaseId },
    mutate: async (tx, a) => {
      const bc = await tx.findByIdOrThrow<BusinessCaseRow>("BusinessCase", ctx.workspaceId, a.businessCaseId);
      if (bc.lifecycle === a.to) {
        return { result: bc, objectId: bc.id, events: [] };
      }
      if (!canTransition(bc.lifecycle, a.to as Lifecycle)) {
        throw new InvariantError(`illegal lifecycle transition ${bc.lifecycle} → ${a.to}`);
      }
      const row = await tx.updateById<BusinessCaseRow>("BusinessCase", ctx.workspaceId, bc.id, { lifecycle: a.to });
      return {
        result: row,
        objectId: bc.id,
        events: [{ type: "business_case.lifecycle_changed", entityType: "BusinessCase", entityId: bc.id, payload: { from: bc.lifecycle, to: a.to } }],
      };
    },
  }) as Promise<BusinessCaseRow>;
}

export async function getBusinessCase(ctx: AuthContext, businessCaseId: string): Promise<BusinessCaseRow | null> {
  if (!can(ctx, "view")) throw new ForbiddenError("view", "BusinessCase");
  return getRuntime().repo.findById<BusinessCaseRow>("BusinessCase", ctx.workspaceId, businessCaseId);
}

export async function listBusinessCases(ctx: AuthContext): Promise<BusinessCaseRow[]> {
  if (!can(ctx, "view")) throw new ForbiddenError("view", "BusinessCase");
  return getRuntime().repo.findMany<BusinessCaseRow>("BusinessCase", ctx.workspaceId, {}, { orderBy: { createdAt: "desc" } });
}
