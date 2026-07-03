/**
 * Golden-path end-to-end (CA12) — the whole MVP spine driven THROUGH THE SERVICE LAYER against a
 * fresh SQLite DB, offline, no keys, deterministic:
 *
 *   framework → create case from opportunity → generate value hypothesis (mock AI) →
 *   create + verify a shared link (assert the external present DTO leaks NO guardrail/internal
 *   fields) → close-won opens realization → convert a calc → record 6 monthly measurements →
 *   assert value summary realizedToDate == a hand-computed minor-unit figure →
 *   assert the analytics summary row is rebuilt with the expected columns.
 *
 * Plus: the Northwind seed is deterministic (seed twice → identical canonical hash) and the whole
 * run is MOCK MODE (no ANTHROPIC_API_KEY, no network).
 *
 * Hand-computed realizedToDate: measured efficiency rates [9,8,10,11,12,13] × unit value 100 minor,
 *   monthly = rate×100, realized-to-date = Σ monthly = (9+8+10+11+12+13)×100 = 6300 minor.
 *   Projected baseline 10 → estimated = 6 × (10×100) = 6000 minor. So realized (6300) ≥ estimate.
 */

import { beforeAll, describe, expect, it } from "vitest";
import { getRuntime } from "@/server/services/runtime";
import { systemContext, type AuthContext } from "@/server/auth/types";
import { instantiateUseCase } from "@/server/services/useCaseService";
import { convertCalculationToTracking } from "@/server/services/calculationService";
import { createBusinessCase, transitionLifecycle } from "@/server/services/businessCaseService";
import { setInvestment } from "@/server/services/investmentService";
import { generateValueHypothesis } from "@/server/services/hypothesisService";
import { closeWon } from "@/server/services/realizationService";
import { recordMeasurement } from "@/server/services/measurementService";
import { recomputeValueSummary, getValueSummary } from "@/server/services/valueSummaryService";
import { verifyShareEmail, presentShare } from "@/server/services/shareService";
import {
  rebuildBusinessCaseSummary,
  listBusinessCaseSummaries,
} from "@/server/services/analyticsService";

import { configureSeedRuntime, resetAndSeedNorthwind } from "../prisma/seed/northwind";
import { resetSeedDatabase } from "../prisma/seed/reset";
import { seedFramework } from "../prisma/seed/framework";
import { seedTrackedTemplate } from "../prisma/seed/realization";

interface CardRow { id: string }
interface CalcRow { id: string; mode: string }

const EXPECTED_REALIZED_MINOR = 6300;
const EXPECTED_ESTIMATED_MINOR = 6000;

describe("golden path (service-layer e2e, offline + deterministic)", () => {
  let ctx: AuthContext;
  let businessCaseId: string;
  let realizationScenarioId: string;
  let realizedToDateMinor = 0;
  let presentJson = "";

  beforeAll(async () => {
    // Fresh, deterministic runtime + empty DB.
    const repo = configureSeedRuntime("golden-path");
    await resetSeedDatabase();

    // Workspace + owner (base identity rows no service owns).
    const workspaceId = `gp-ws-0001`;
    await repo.createChild("Workspace", { id: workspaceId, name: "Golden Path Co", slug: "golden-path", defaultCurrency: "USD" });
    const userId = `gp-user-0001`;
    await repo.create("User", workspaceId, { id: userId, email: "owner@golden.example", name: "Olive Owner", orgRole: "owner", canEditFramework: true, status: "active" });
    ctx = { ...systemContext(workspaceId, "seed"), principal: { type: "user", id: userId } };

    // 1. FRAMEWORK — guardrail + shared global + use cases (incl. linked-input DAG) + a tracked template.
    await seedFramework(ctx);
    const tracked = await seedTrackedTemplate(ctx);

    // CRM opportunity to build the case from.
    const accountId = `gp-acct-0001`;
    const opportunityId = `gp-opp-0001`;
    await repo.create("Account", workspaceId, { id: accountId, name: "Contoso Ltd", industry: "Manufacturing", numberOfEmployees: 1200, annualRevenueMinor: 1850000000, crmExternalId: "CRM-1" });
    await repo.create("Opportunity", workspaceId, { id: opportunityId, accountId, name: "Contoso Expansion", amountMinor: 12000000, currency: "USD", stage: "Proposal", status: "open", crmExternalId: "CRM-OPP-1" });

    // 2. CREATE CASE FROM OPPORTUNITY (+ a tracked card + investment).
    const bc = await createBusinessCase(ctx, { name: "Contoso Expansion", ownerUserId: userId, opportunityId, levelOfDetail: "HIGH" });
    businessCaseId = bc.businessCase.id;
    await instantiateUseCase(ctx, { scenarioId: bc.baselineScenario.id, templateUseCaseId: tracked.useCaseId, order: 0 });
    // Tiny investment → ROI well above the 15x guardrail, so the case IS out-of-guardrail internally
    // (proves the external present DTO redaction is doing real work below).
    await setInvestment(ctx, { scenarioId: bc.baselineScenario.id, fees: [{ name: "License", feeType: "recurring", interval: "year", yearValuesMinor: [100] }] });

    // 3. GENERATE VALUE HYPOTHESIS (mock AI, deterministic, offline).
    const hyp = await generateValueHypothesis(ctx, { businessCaseId, templateKind: "value_hypothesis" });
    expect(hyp.generatedBy).toBe("mock");
    expect(hyp.priorities.length).toBeGreaterThan(0);
    expect(hyp.challenges.length).toBeGreaterThan(0);
    expect(hyp.futureState.length).toBeGreaterThan(0);

    // 4. SHARE — create link + verify email stub + build the redacted external DTO.
    await transitionLifecycle(ctx, { businessCaseId, to: "editing" });
    await transitionLifecycle(ctx, { businessCaseId, to: "saved" });
    await transitionLifecycle(ctx, { businessCaseId, to: "shared" });
    const token = `gp-share-token`;
    await repo.createChild("SharedLink", {
      id: `gp-share-0001`,
      workspaceId,
      businessCaseId,
      token,
      accessLevel: "present_readonly",
      scope: "view",
      requireEmailVerify: true,
      revokedAt: null,
      expiresAt: null,
    });
    const verified = await verifyShareEmail(token, "buyer@contoso.example");
    expect(verified.verified).toBe(true);
    expect(verified.businessCaseId).toBe(businessCaseId);
    // The link requires email verification; present with the proof minted by /verify.
    const dto = await presentShare(token, { verificationProof: verified.collaboratorId });
    expect(dto).not.toBeNull();
    presentJson = JSON.stringify(dto);

    // 5. CLOSE-WON → single realization scenario; then CONVERT the tracked calc.
    const cw = await closeWon(ctx, { businessCaseId, baselineScenarioId: bc.baselineScenario.id });
    realizationScenarioId = cw.realizationScenario.id;
    const cards = await repo.findMany<CardRow>("UseCaseCard", workspaceId, { scenarioId: realizationScenarioId });
    let trackedCalc: CalcRow | null = null;
    for (const c of cards) {
      const found = await repo.findFirst<CalcRow>("Calculation", workspaceId, { useCaseCardId: c.id, name: "Throughput value" });
      if (found) { trackedCalc = found; break; }
    }
    if (!trackedCalc) throw new Error("tracked realization calc not found");
    const conv = await convertCalculationToTracking(ctx, { calculationId: trackedCalc.id });

    // 6. RECORD 6 MONTHLY MEASUREMENTS (one dip, then recovery to at/above estimate).
    const points: [string, number][] = [["2026-01", 9], ["2026-02", 8], ["2026-03", 10], ["2026-04", 11], ["2026-05", 12], ["2026-06", 13]];
    for (const [month, value] of points) {
      await recordMeasurement(ctx, { calcInputId: conv.improvementInputId, month, value });
    }

    // 7. VALUE SUMMARY.
    const summary = await recomputeValueSummary(ctx, { scenarioId: realizationScenarioId });
    realizedToDateMinor = summary.realizedToDateMinor;

    // 8. ANALYTICS read model rebuild (the sole writer).
    const rt = getRuntime();
    await rebuildBusinessCaseSummary(rt.repo, workspaceId, businessCaseId, { clock: rt.clock, idGen: rt.idGen });
  });

  it("runs in MOCK MODE with no Anthropic key and no network", () => {
    expect(process.env.ANTHROPIC_API_KEY).toBeFalsy();
  });

  it("value summary realizedToDate equals the hand-computed minor-unit figure", async () => {
    expect(realizedToDateMinor).toBe(EXPECTED_REALIZED_MINOR);
    const persisted = await getValueSummary(ctx, realizationScenarioId);
    expect(persisted).not.toBeNull();
    expect(persisted!.realizedToDateMinor).toBe(EXPECTED_REALIZED_MINOR);
    expect(persisted!.estimatedToDateMinor).toBe(EXPECTED_ESTIMATED_MINOR);
    expect(persisted!.realizedToDateMinor).toBeGreaterThanOrEqual(persisted!.estimatedToDateMinor);
    // 6 monthly points in the over-time series.
    expect(persisted!.overTimeJson.map((o) => o.month)).toEqual(["2026-01", "2026-02", "2026-03", "2026-04", "2026-05", "2026-06"]);
    expect(persisted!.overTimeJson.map((o) => o.realizedMinor)).toEqual([900, 800, 1000, 1100, 1200, 1300]);
  });

  it("external present DTO carries NO guardrailFlag or internal/financial fields", () => {
    // Redaction (blueprint R6): the external payload must never leak the internal guardrail signal,
    // ROI/investment figures, notes, or PII — even though this case is out-of-guardrail internally.
    expect(presentJson).not.toContain("guardrailFlag");
    expect(presentJson).not.toContain("roi");
    expect(presentJson).not.toContain("Minor");
    expect(presentJson).not.toContain("investment");
    expect(presentJson).not.toContain("email");
    // But the curated, non-sensitive shape IS present.
    expect(presentJson).toContain("Contoso Expansion");
  });

  it("analytics summary row is rebuilt with the expected columns", async () => {
    const summaries = await listBusinessCaseSummaries(ctx);
    const row = summaries.find((s) => s.businessCaseId === businessCaseId);
    expect(row).toBeTruthy();
    // Expected projected + realized columns.
    expect(row!.currency).toBe("USD");
    expect(row!.accountName).toBe("Contoso Ltd");
    expect(row!.useCaseCount).toBeGreaterThanOrEqual(1);
    expect(typeof row!.annualBenefitMinor).toBe("number");
    expect(typeof row!.annualInvestmentMinor).toBe("number");
    expect(row!.roi).not.toBeNull(); // investment present → ROI computed
    // Realized-to-date is projected from the CA7 ValueSummary (6300 minor).
    expect(row!.valueRealizedToDateMinor).toBe(EXPECTED_REALIZED_MINOR);
  });
});

describe("seed determinism (seed twice → identical canonical hash)", () => {
  it("produces identical Northwind row hashes and stable counts across two fresh runs", async () => {
    const first = await resetAndSeedNorthwind();
    const second = await resetAndSeedNorthwind();
    expect(second.hash).toBe(first.hash);
    // Sanity on the seeded shape.
    expect(first.counts.businessCases).toBe(3);
    expect(first.counts.accounts).toBe(3);
    expect(first.counts.measurements).toBe(9); // 3 (below) + 6 (mature)
    expect(first.counts.summaryRows).toBe(3);
    expect(first.figures.matureRealizedToDateMinor).toBe(EXPECTED_REALIZED_MINOR);
    expect(first.figures.matureEstimatedToDateMinor).toBe(EXPECTED_ESTIMATED_MINOR);
    expect(first.figures.belowRealizedToDateMinor).toBeLessThan(first.figures.belowEstimatedToDateMinor);
  });
});
