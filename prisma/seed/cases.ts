/**
 * Northwind seed — CRM accounts/opportunities and the pre-sale business case (CA12).
 *
 * Accounts + Opportunities are CRM-shaped base rows (no CA3 service owns them, exactly like the
 * Workspace/User identity rows), so they are written through the tenant repo on a dedicated
 * deterministic id stream. The business cases themselves are built entirely through the CA3/CA5/CA11
 * services (create → instantiate cards → investment → hypothesis → lifecycle → share link).
 */

import type { AuthContext } from "../../src/server/auth/types";
import type { TenantRepo } from "../../src/server/db/tenantRepo";
import type { IdGen } from "../../src/lib/ids";
import { getRuntime } from "../../src/server/services/runtime";
import { createBusinessCase, transitionLifecycle } from "../../src/server/services/businessCaseService";
import { instantiateUseCase } from "../../src/server/services/useCaseService";
import { setInvestment } from "../../src/server/services/investmentService";
import { generateValueHypothesis } from "../../src/server/services/hypothesisService";
import type { FrameworkSeed } from "./framework";

export interface AccountSeed {
  contosoAccountId: string;
  contosoOppId: string;
  fabrikamAccountId: string;
  fabrikamOppId: string;
  adventureAccountId: string;
  adventureOppId: string;
}

/**
 * Two named accounts (Contoso, Fabrikam) plus a third (Adventure Works) for the mature realization
 * case, each with one opportunity. CRM-shaped fields; amounts in minor units; a fixed close date so
 * the deterministic hash (which strips volatile timestamps) stays stable while the value is real.
 */
export async function seedAccounts(ctx: AuthContext, idGen: IdGen): Promise<AccountSeed> {
  const repo = getRuntime().repo;
  const ws = ctx.workspaceId;

  async function account(name: string, industry: string, employees: number, revenueMinor: number, ext: string): Promise<string> {
    const id = idGen.next();
    await repo.create("Account", ws, { id, name, industry, numberOfEmployees: employees, annualRevenueMinor: revenueMinor, crmExternalId: ext });
    return id;
  }
  async function opportunity(accountId: string, name: string, amountMinor: number, stage: string, status: string, ext: string): Promise<string> {
    const id = idGen.next();
    await repo.create("Opportunity", ws, {
      id,
      accountId,
      name,
      amountMinor,
      currency: "USD",
      closeDate: new Date("2026-03-15T00:00:00Z"),
      stage,
      status,
      crmExternalId: ext,
    });
    return id;
  }

  const contosoAccountId = await account("Contoso Ltd", "Manufacturing", 1200, 1850000000, "001SF000ContosoAA");
  const contosoOppId = await opportunity(contosoAccountId, "Contoso Platform Expansion", 12000000, "Proposal", "open", "006SF000ContosoExp");

  const fabrikamAccountId = await account("Fabrikam Inc", "Retail", 800, 1200000000, "001SF000FabrikamBB");
  const fabrikamOppId = await opportunity(fabrikamAccountId, "Fabrikam Rollout", 9000000, "Closed Won", "won", "006SF000FabrikamRoll");

  const adventureAccountId = await account("Adventure Works", "Logistics", 450, 900000000, "001SF000AdventureCC");
  const adventureOppId = await opportunity(adventureAccountId, "Adventure Works Renewal", 15000000, "Closed Won", "won", "006SF000AdventureRen");

  return { contosoAccountId, contosoOppId, fabrikamAccountId, fabrikamOppId, adventureAccountId, adventureOppId };
}

export interface PreSaleSeed {
  businessCaseId: string;
  baselineScenarioId: string;
  cardIds: string[];
  hypothesisId: string;
  sharedLinkToken: string;
}

/**
 * Case 1 — pre-sale, OPEN. Contoso expansion with a value hypothesis, three instantiated use-case
 * cards, an investment (live ROI ≈ 4.2x, inside the 3x–15x guardrail), and a shared link with the
 * email-verify stub. Drives the golden-path share step.
 */
export async function seedPreSaleCase(
  ctx: AuthContext,
  fw: FrameworkSeed,
  accounts: AccountSeed,
  ownerUserId: string,
  baseIdGen: IdGen,
): Promise<PreSaleSeed> {
  const bc = await createBusinessCase(ctx, {
    name: "Contoso Platform Expansion",
    ownerUserId,
    opportunityId: accounts.contosoOppId,
    levelOfDetail: "HIGH",
    contractLengthMonths: 12,
  });
  const scenarioId = bc.baselineScenario.id;

  // Three cards across cost / revenue / risk → annual benefit ≈ $500k.
  const card1 = await instantiateUseCase(ctx, { scenarioId, templateUseCaseId: fw.useCases.supportCost, order: 0 });
  const card2 = await instantiateUseCase(ctx, { scenarioId, templateUseCaseId: fw.useCases.upsellRevenue, order: 1 });
  const card3 = await instantiateUseCase(ctx, { scenarioId, templateUseCaseId: fw.useCases.complianceRisk, order: 2 });

  await setInvestment(ctx, {
    scenarioId,
    fees: [
      { name: "Platform license", feeType: "recurring", interval: "year", yearValuesMinor: [12000000] }, // $120k/yr
      { name: "Implementation", feeType: "one_time", interval: "year", yearValuesMinor: [3000000] }, // $30k one-time
    ],
  });

  const hypothesis = await generateValueHypothesis(ctx, {
    businessCaseId: bc.businessCase.id,
    templateKind: "value_hypothesis",
  });

  // Advance lifecycle draft → editing → saved → shared so the case reads as an active pre-sale deal.
  await transitionLifecycle(ctx, { businessCaseId: bc.businessCase.id, to: "editing" });
  await transitionLifecycle(ctx, { businessCaseId: bc.businessCase.id, to: "saved" });
  await transitionLifecycle(ctx, { businessCaseId: bc.businessCase.id, to: "shared" });

  // Shared link (email-verify stub). There is no create-share-link service (share creation is a
  // deliberate direct-UI action, excluded from MCP/agent reach), so the link row is written through
  // the repo on the base id stream — the same pattern CA9's own tests use.
  const token = `nw-share-${bc.businessCase.id}`;
  const repo: TenantRepo = getRuntime().repo;
  await repo.createChild("SharedLink", {
    id: baseIdGen.next(),
    workspaceId: ctx.workspaceId,
    businessCaseId: bc.businessCase.id,
    token,
    accessLevel: "present_readonly",
    scope: "view",
    // Open (no email gate) so the one-command demo's /present works without a verify round-trip.
    // The financial/PII redaction still applies. Set true to require the /verify email-stub flow.
    requireEmailVerify: false,
    revokedAt: null,
    expiresAt: null,
  });

  return {
    businessCaseId: bc.businessCase.id,
    baselineScenarioId: scenarioId,
    cardIds: [card1.id, card2.id, card3.id],
    hypothesisId: hypothesis.id,
    sharedLinkToken: token,
  };
}
