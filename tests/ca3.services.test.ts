/**
 * CA3 acceptance tests: snapshot integrity, template-edit isolation, global-input propagation,
 * one-way conversion mechanics, fixture determinism, cross-tenant 404, and audit-chain verify.
 *
 * Integration tests against the dev SQLite DB (run `npm run db:setup` first). Each test starts
 * from a clean DB via `resetDatabase()`.
 */

import { beforeEach, describe, expect, it } from "vitest";
import {
  buildFixture,
  resetDatabase,
  snapshotWorkspace,
  configureDeterministicRuntime,
} from "./fixtures/builder";
import { getRuntime } from "@/server/services/runtime";
import { canonicalize } from "@/lib/canonicalize";
import { collectRefs, type AstNode } from "@/server/services/astShape";
import { convertCalculationToTracking } from "@/server/services/calculationService";
import { updateGlobalInput, resolveLinkedGlobalValue } from "@/server/services/globalInputService";
import { getBusinessCase, transitionLifecycle } from "@/server/services/businessCaseService";
import { verifyChainProvisional } from "@/server/audit/types";
import { NotFoundError, InvariantError } from "@/server/services/errors";

interface CalcRow { id: string; mode: string }
interface InputRow { id: string; refName: string; displayName: string; valueNumber: number | null; locked: boolean; category: string | null; valueMode: string; projectionSnapshotJson: unknown }
interface SubtotalRow { id: string; ast: unknown; isPrimary: boolean }

async function cardCalcId(workspaceId: string, cardId: string): Promise<string> {
  const calc = await getRuntime().repo.findFirst<CalcRow>("Calculation", workspaceId, { useCaseCardId: cardId });
  if (!calc) throw new Error("card calc not found");
  return calc.id;
}

beforeEach(async () => {
  await resetDatabase();
});

describe("snapshot instantiation", () => {
  it("copies template calc ASTs byte-identical onto the card", async () => {
    const f = await buildFixture({ seed: "snap" });
    const repo = getRuntime().repo;

    const templateSub = await repo.findFirstChild<SubtotalRow>("Subtotal", { calculationId: f.templateCalcIds[0], isPrimary: true });
    const cardCalc = await cardCalcId(f.workspaceId, f.cardIds[0]!);
    const cardSub = await repo.findFirstChild<SubtotalRow>("Subtotal", { calculationId: cardCalc, isPrimary: true });

    expect(templateSub).toBeTruthy();
    expect(cardSub).toBeTruthy();
    expect(canonicalize(cardSub!.ast)).toBe(canonicalize(templateSub!.ast));
  });

  it("keeps the card unchanged when the template is edited afterward (snapshot isolation)", async () => {
    const f = await buildFixture({ seed: "iso" });
    const repo = getRuntime().repo;

    const cardCalc = await cardCalcId(f.workspaceId, f.cardIds[0]!);
    const cardSubBefore = await repo.findFirstChild<SubtotalRow>("Subtotal", { calculationId: cardCalc, isPrimary: true });
    const before = canonicalize(cardSubBefore!.ast);

    // Mutate the TEMPLATE subtotal directly (simulating a framework edit).
    const templateSub = await repo.findFirstChild<SubtotalRow>("Subtotal", { calculationId: f.templateCalcIds[0], isPrimary: true });
    await repo.updateChild("Subtotal", { id: templateSub!.id }, { ast: { kind: "num", value: 999 } });

    const cardSubAfter = await repo.findFirstChild<SubtotalRow>("Subtotal", { calculationId: cardCalc, isPrimary: true });
    const templateSubAfter = await repo.findFirstChild<SubtotalRow>("Subtotal", { calculationId: f.templateCalcIds[0], isPrimary: true });

    expect(canonicalize(cardSubAfter!.ast)).toBe(before); // card untouched
    expect(canonicalize(templateSubAfter!.ast)).not.toBe(before); // template changed → real delta
  });
});

describe("global-input propagation (by reference)", () => {
  it("re-resolves the new benchmark value on the referencing instance input", async () => {
    const f = await buildFixture({ seed: "prop" });
    const repo = getRuntime().repo;
    const cardCalc = await cardCalcId(f.workspaceId, f.cardIds[0]!);
    const hourly = await repo.findFirst<InputRow>("CalcInput", f.workspaceId, { calculationId: cardCalc, refName: "hourly_cost" });

    expect(await resolveLinkedGlobalValue(f.ctx, hourly!.id)).toBe(7500);

    await updateGlobalInput(f.ctx, { globalInputId: f.globalInputId, valueMinor: 9000 });

    expect(await resolveLinkedGlobalValue(f.ctx, hourly!.id)).toBe(9000);
  });
});

describe("one-way estimate → actual conversion", () => {
  it("flips mode, creates the ImprovementMetric, freezes+locks the baseline, and swaps the subtotal ref", async () => {
    const f = await buildFixture({ seed: "conv" });
    const repo = getRuntime().repo;
    const calcId = await cardCalcId(f.workspaceId, f.cardIds[0]!);

    const res = await convertCalculationToTracking(f.ctx, { calculationId: calcId, improvementInputRefName: "minutes_saved" });
    expect(res.improvementRefName).toBe("minutes_saved_actual");

    const calc = await repo.findById<CalcRow>("Calculation", f.workspaceId, calcId);
    expect(calc!.mode).toBe("tracking");

    const improvement = await repo.findFirst<InputRow>("CalcInput", f.workspaceId, { calculationId: calcId, refName: "minutes_saved_actual" });
    expect(improvement!.category).toBe("ImprovementMetric");
    expect(improvement!.valueMode).toBe("timeseries");

    const baseline = await repo.findFirst<InputRow>("CalcInput", f.workspaceId, { calculationId: calcId, refName: "minutes_saved" });
    expect(baseline!.valueNumber).toBe(5); // immutable baseline value preserved
    expect(baseline!.locked).toBe(true);
    expect(baseline!.displayName).toContain("(baseline)");
    expect(baseline!.projectionSnapshotJson).toBeTruthy();

    const primary = await repo.findFirstChild<SubtotalRow>("Subtotal", { calculationId: calcId, isPrimary: true });
    const refs = collectRefs(primary!.ast as AstNode);
    expect(refs).toContain("minutes_saved_actual");
    expect(refs).not.toContain("minutes_saved");
  });

  it("rejects a second conversion (one-way)", async () => {
    const f = await buildFixture({ seed: "conv2" });
    const calcId = await cardCalcId(f.workspaceId, f.cardIds[0]!);
    await convertCalculationToTracking(f.ctx, { calculationId: calcId });
    await expect(convertCalculationToTracking(f.ctx, { calculationId: calcId })).rejects.toBeInstanceOf(InvariantError);
  });
});

describe("fixture determinism", () => {
  it("produces identical row hashes across two builds with the same seed", async () => {
    const repo1 = configureDeterministicRuntime("det");
    await resetDatabase();
    const a = await buildFixture({ seed: "det" });
    const h1 = await snapshotWorkspace(repo1, a.workspaceId);

    await resetDatabase();
    const repo2 = configureDeterministicRuntime("det");
    const b = await buildFixture({ seed: "det" });
    const h2 = await snapshotWorkspace(repo2, b.workspaceId);

    expect(a.workspaceId).toBe(b.workspaceId); // deterministic ids
    expect(h1).toBe(h2);
  });
});

describe("tenant isolation", () => {
  it("returns 404 (null / NotFoundError) for cross-workspace access", async () => {
    const a = await buildFixture({ seed: "tenant-a" });
    const b = await buildFixture({ seed: "tenant-b" });

    // read across tenants → null
    expect(await getBusinessCase(a.ctx, b.businessCaseId)).toBeNull();
    // mutate across tenants → NotFoundError (not 403)
    await expect(transitionLifecycle(a.ctx, { businessCaseId: b.businessCaseId, to: "saved" })).rejects.toBeInstanceOf(NotFoundError);
    // own tenant still works
    expect(await getBusinessCase(a.ctx, a.businessCaseId)).toBeTruthy();
  });
});

describe("audit hash chain", () => {
  it("verifies intact and detects a tampered row", async () => {
    const f = await buildFixture({ seed: "audit" });
    const repo = getRuntime().repo;

    const intact = await verifyChainProvisional(repo, f.workspaceId);
    expect(intact.ok).toBe(true);

    const first = await repo.findFirst<{ id: string }>("AuditEvent", f.workspaceId, {}, { orderBy: { seq: "asc" } });
    await repo.updateById("AuditEvent", f.workspaceId, first!.id, { action: "tampered.action" });

    const broken = await verifyChainProvisional(repo, f.workspaceId);
    expect(broken.ok).toBe(false);
  });
});
