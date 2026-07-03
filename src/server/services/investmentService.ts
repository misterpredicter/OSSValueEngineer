/**
 * investmentService — a scenario's investment (fees). One `Investment` per scenario
 * (`scenarioId @unique`); `setInvestment` replaces the fee set idempotently. Fee amounts are
 * carried per-year in `yearValuesJson`; money is minor units. The valuation engine (CA4)
 * consumes these to compute annualInvestment/payback.
 */

import { z } from "zod";
import { runMutation } from "./kernel";
import { can, type AuthContext } from "../auth/types";
import { ForbiddenError } from "./errors";
import { getRuntime } from "./runtime";

const feeSpec = z.object({
  name: z.string().min(1),
  feeType: z.enum(["recurring", "one_time"]),
  interval: z.string().min(1).default("year"),
  /** Minor-unit amounts, one per contract year. */
  yearValuesMinor: z.array(z.number().int()).min(1),
});
const setSchema = z.object({
  scenarioId: z.string().min(1),
  fees: z.array(feeSpec).default([]),
});
export type SetInvestmentArgs = z.infer<typeof setSchema>;

export interface InvestmentRow {
  id: string;
  scenarioId: string;
}
interface FeeRow {
  id: string;
}

export async function setInvestment(ctx: AuthContext, args: SetInvestmentArgs) {
  return runMutation<SetInvestmentArgs, InvestmentRow>({
    ctx,
    permission: "edit",
    action: "investment.set",
    auditObjectType: "Investment",
    schema: setSchema,
    rawArgs: args,
    object: { type: "Scenario", id: args.scenarioId },
    mutate: async (tx, a, rt) => {
      await tx.findByIdOrThrow("Scenario", ctx.workspaceId, a.scenarioId);

      // one Investment per scenario; replace fees on re-set
      let investment = await tx.findFirstChild<InvestmentRow>("Investment", { scenarioId: a.scenarioId });
      if (!investment) {
        const id = rt.idGen.next();
        investment = await tx.createChild<InvestmentRow>("Investment", { id, scenarioId: a.scenarioId });
      } else {
        await tx.deleteManyChild("InvestmentFee", { investmentId: investment.id });
      }

      for (const fee of a.fees) {
        await tx.createChild<FeeRow>("InvestmentFee", {
          id: rt.idGen.next(),
          investmentId: investment.id,
          name: fee.name,
          feeType: fee.feeType,
          interval: fee.interval,
          yearValuesJson: fee.yearValuesMinor,
        });
      }

      return {
        result: investment,
        objectId: investment.id,
        events: [{ type: "investment.set", entityType: "Investment", entityId: investment.id, payload: { scenarioId: a.scenarioId, feeCount: a.fees.length } }],
      };
    },
  }) as Promise<InvestmentRow>;
}

export async function getInvestment(ctx: AuthContext, scenarioId: string): Promise<InvestmentRow | null> {
  if (!can(ctx, "view")) throw new ForbiddenError("view", "Investment");
  const rt = getRuntime();
  await rt.repo.findByIdOrThrow("Scenario", ctx.workspaceId, scenarioId);
  return rt.repo.findFirstChild<InvestmentRow>("Investment", { scenarioId }, { include: { fees: true } });
}
