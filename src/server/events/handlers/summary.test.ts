/**
 * CA8 tests — BusinessCaseSummary read-model rebuild + analytics rollups.
 *
 *   1. a DomainEvent for a case rebuilds its summary row to the expected valuation columns;
 *   2. the summary is written ONLY by the CA8 service (static source scan — never hand-set);
 *   3. the pipeline rollup groups summaries by opportunity stage;
 *   4. the use-case rollup aggregates by source template with a win-rate;
 *   5. a measurement event re-resolves to the owning case and rebuilds it.
 */

import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { buildFixture, resetDatabase } from "../../../../tests/fixtures/builder";
import { prisma } from "../../db/client";
import { getRuntime } from "../../services/runtime";
import { resetDomainEventHandlers, dispatchWorkspace } from "../outbox";
import { registerSummaryHandler } from "./summary";
import {
  getPipelineRollup,
  getUseCaseRollup,
  listBusinessCaseSummaries,
  type BusinessCaseSummaryRow,
} from "../../services/analyticsService";
import { createBusinessCase, transitionLifecycle } from "../../services/businessCaseService";
import { recordMeasurement } from "../../services/measurementService";
import { convertCalculationToTracking } from "../../services/calculationService";

async function sweep(workspaceId: string): Promise<number> {
  const rt = getRuntime();
  return dispatchWorkspace(rt.repo, workspaceId, { clock: rt.clock, idGen: rt.idGen });
}

/** The builder's resetDatabase() misses these read-model + CRM tables; deterministic ids in this
 *  suite would collide with rows left in the shared physical DB, so wipe them too. */
async function wipeExtraTables(): Promise<void> {
  await prisma.$executeRawUnsafe("PRAGMA foreign_keys=OFF");
  for (const key of ["businessCaseSummary", "valueSummary", "measurement", "milestone", "roiGuardrail", "opportunity", "account"]) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await (prisma as unknown as Record<string, { deleteMany(a: unknown): Promise<unknown> }>)[key]!.deleteMany({});
  }
  await prisma.$executeRawUnsafe("PRAGMA foreign_keys=ON");
}

describe("BusinessCaseSummary rebuild handler", () => {
  beforeEach(async () => {
    await resetDatabase();
    await wipeExtraTables();
    resetDomainEventHandlers();
  });

  it("rebuilds the summary to expected valuation columns from a case event", async () => {
    const fx = await buildFixture({ seed: "ca8-rebuild" });
    registerSummaryHandler();

    const dispatched = await sweep(fx.workspaceId);
    expect(dispatched).toBeGreaterThan(0);

    const summaries = await listBusinessCaseSummaries(fx.ctx);
    expect(summaries).toHaveLength(1);
    const s = summaries[0]!;

    // Card1 support savings = 4000*5/60 * 7500 * 12 = 30_000_000; Card2 upsell = 50*20000*12 = 12_000_000.
    expect(s.businessCaseId).toBe(fx.businessCaseId);
    expect(s.annualBenefitMinor).toBe(42_000_000);
    expect(s.annualInvestmentMinor).toBe(1_200_000); // recurring year-1 fee
    expect(s.roi).toBeCloseTo(35, 6);
    expect(s.paybackMonths).toBe(0);
    expect(s.useCaseCount).toBe(2);
    expect(s.contractLengthMonths).toBe(12);
    expect(s.currency).toBe("USD");
    expect(s.scenarioMode).toBe("baseline");
    expect(s.url).toBe(`/cases/${fx.businessCaseId}`);
    // internal-only guardrailFlag must never leak into the projection
    expect(Object.keys(s)).not.toContain("guardrailFlag");
  });

  it("is idempotent: a second sweep with no new events leaves one row with identical values", async () => {
    const fx = await buildFixture({ seed: "ca8-idem" });
    registerSummaryHandler();
    await sweep(fx.workspaceId);
    const first = (await listBusinessCaseSummaries(fx.ctx))[0]!;

    // Re-record the same measurement-free rebuild by re-dispatching (no undispatched events remain).
    await sweep(fx.workspaceId);
    const after = await listBusinessCaseSummaries(fx.ctx);
    expect(after).toHaveLength(1);
    expect(after[0]!.annualBenefitMinor).toBe(first.annualBenefitMinor);
    expect(after[0]!.id).toBe(first.id);
  });

  it("groups the pipeline rollup by opportunity stage", async () => {
    const fx = await buildFixture({ seed: "ca8-pipeline" });
    registerSummaryHandler();
    const rt = getRuntime();

    // Two opportunity-linked cases in distinct stages.
    const accountId = rt.idGen.next();
    await rt.repo.create("Account", fx.workspaceId, { id: accountId, name: "Globex" });
    const mkOpp = async (stage: string): Promise<string> => {
      const id = rt.idGen.next();
      await rt.repo.create("Opportunity", fx.workspaceId, { id, accountId, name: `Opp ${stage}`, currency: "USD", stage, status: "open" });
      return id;
    };
    const oppA = await mkOpp("Discovery");
    const oppB = await mkOpp("Proposal");
    await createBusinessCase(fx.ctx, { name: "Case A", ownerUserId: fx.userId, opportunityId: oppA });
    await createBusinessCase(fx.ctx, { name: "Case B", ownerUserId: fx.userId, opportunityId: oppB });

    await sweep(fx.workspaceId);

    const rollup = await getPipelineRollup(fx.ctx);
    const stages = rollup.map((r) => r.stage).sort();
    expect(stages).toContain("Discovery");
    expect(stages).toContain("Proposal");
    expect(stages).toContain("Unstaged"); // the fixture's own opp-less case
    const discovery = rollup.find((r) => r.stage === "Discovery")!;
    expect(discovery.caseCount).toBe(1);
  });

  it("aggregates the use-case rollup by template with a win-rate", async () => {
    const fx = await buildFixture({ seed: "ca8-usecase" });
    registerSummaryHandler();

    // Move the fixture case to a won lifecycle so win-rate is 1 for its two use cases.
    await transitionLifecycle(fx.ctx, { businessCaseId: fx.businessCaseId, to: "saved" });
    await transitionLifecycle(fx.ctx, { businessCaseId: fx.businessCaseId, to: "closed_won" });
    await sweep(fx.workspaceId);

    const rollup = await getUseCaseRollup(fx.ctx);
    expect(rollup).toHaveLength(2);
    for (const uc of rollup) {
      expect(uc.cardCount).toBe(1);
      expect(uc.caseCount).toBe(1);
      expect(uc.winRate).toBe(1);
    }
    // benefit-ranked ordering: the larger contributor comes first
    expect(rollup[0]!.totalAnnualBenefitMinor).toBeGreaterThanOrEqual(rollup[1]!.totalAnnualBenefitMinor);
  });

  it("re-resolves a measurement event to its owning case and rebuilds", async () => {
    const fx = await buildFixture({ seed: "ca8-measure" });
    registerSummaryHandler();
    await sweep(fx.workspaceId);

    // Convert card1's calc to tracking, then record a measurement against the new ImprovementMetric.
    const rt = getRuntime();
    const card1Calc = await rt.repo.findFirst<{ id: string }>("Calculation", fx.workspaceId, { useCaseCardId: fx.cardIds[0] });
    const conv = await convertCalculationToTracking(fx.ctx, { calculationId: card1Calc!.id });
    await recordMeasurement(fx.ctx, { calcInputId: conv.improvementInputId, month: "2026-01", value: 300 });

    const rebuilt = await sweep(fx.workspaceId);
    expect(rebuilt).toBeGreaterThan(0);
    const s = (await listBusinessCaseSummaries(fx.ctx))[0]!;
    expect(s.businessCaseId).toBe(fx.businessCaseId); // the measurement event resolved to the case
  });
});

describe("BusinessCaseSummary is never hand-set", () => {
  it("only analyticsService writes the BusinessCaseSummary model", () => {
    const srcRoot = join(process.cwd(), "src");
    const writeCall = /\.(create|createChild|updateById|updateChild|upsertChild|update|upsert)\s*(<[^>]*>)?\s*\(\s*["']BusinessCaseSummary["']/;
    const offenders: string[] = [];

    const walk = (dir: string): void => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) {
          if (entry.name === "node_modules" || entry.name === ".next") continue;
          walk(full);
        } else if (/\.(ts|tsx)$/.test(entry.name) && !entry.name.endsWith(".test.ts") && !entry.name.endsWith(".test.tsx")) {
          const text = readFileSync(full, "utf8");
          if (writeCall.test(text)) offenders.push(full);
        }
      }
    };
    walk(srcRoot);

    expect(offenders).toHaveLength(1);
    expect(offenders[0]).toMatch(/services[\\/]analyticsService\.ts$/);
  });
});
