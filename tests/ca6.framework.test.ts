/**
 * CA6 framework-authoring service tests (integration, dev SQLite DB): global-input impact count,
 * ROI guardrail get/set with self-serve permission gating, and use-case detail loading.
 *
 * Run against your own DB: DATABASE_URL="file:./tmp-ca6.db" npx vitest run tests/ca6.framework.test.ts
 */

import { beforeEach, describe, expect, it } from "vitest";
import { buildFixture, resetDatabase } from "./fixtures/builder";
import {
  getRoiGuardrail,
  getUseCaseDetail,
  globalInputImpact,
  listFrameworkUseCases,
  setRoiGuardrail,
} from "@/server/services/frameworkAuthoring";
import { ForbiddenError, ValidationError } from "@/server/services/errors";
import type { AuthContext } from "@/server/auth/types";

beforeEach(async () => {
  await resetDatabase();
});

describe("global-input impact", () => {
  it("counts the distinct use cases (and live cards) that reference a global input", async () => {
    const f = await buildFixture({ seed: "ca6-impact" });
    const impact = await globalInputImpact(f.ctx, f.globalInputId);

    // The fixture's "Fully-loaded hourly cost" global is referenced by exactly one use case
    // ("Reduce support handling cost") and one instantiated card built from it.
    expect(impact.count).toBe(1);
    expect(impact.useCases.map((u) => u.name)).toContain("Reduce support handling cost");
    expect(impact.cardCount).toBe(1);
  });

  it("returns zero impact for a global no calc references", async () => {
    const f = await buildFixture({ seed: "ca6-impact0" });
    const { createGlobalInput } = await import("@/server/services/globalInputService");
    const orphan = await createGlobalInput(f.ctx, { name: "Unused benchmark", type: "Number", valueNumber: 1 });
    const impact = await globalInputImpact(f.ctx, orphan.id);
    expect(impact.count).toBe(0);
    expect(impact.cardCount).toBe(0);
  });
});

describe("ROI guardrail editor", () => {
  it("sets and reads the min/max band", async () => {
    const f = await buildFixture({ seed: "ca6-guard" });
    await setRoiGuardrail(f.ctx, { minRoi: 3, maxRoi: 15 });
    const gr = await getRoiGuardrail(f.ctx);
    expect(gr.minRoi).toBe(3);
    expect(gr.maxRoi).toBe(15);
  });

  it("upserts (a second set overwrites, does not duplicate)", async () => {
    const f = await buildFixture({ seed: "ca6-guard2" });
    await setRoiGuardrail(f.ctx, { minRoi: 3, maxRoi: 15 });
    await setRoiGuardrail(f.ctx, { minRoi: 2, maxRoi: 10 });
    const gr = await getRoiGuardrail(f.ctx);
    expect(gr.minRoi).toBe(2);
    expect(gr.maxRoi).toBe(10);
  });

  it("rejects min > max", async () => {
    const f = await buildFixture({ seed: "ca6-guard3" });
    await expect(setRoiGuardrail(f.ctx, { minRoi: 15, maxRoi: 3 })).rejects.toBeInstanceOf(ValidationError);
  });

  it("gates authoring behind the edit permission (viewer denied — self-serve requires edit, not admin)", async () => {
    const f = await buildFixture({ seed: "ca6-perm" });
    const viewer: AuthContext = { ...f.ctx, orgRole: "viewer" };
    await expect(setRoiGuardrail(viewer, { minRoi: 3, maxRoi: 15 })).rejects.toBeInstanceOf(ForbiddenError);

    // A plain member (below admin) CAN author — proving there is no admin-only gate.
    const member: AuthContext = { ...f.ctx, orgRole: "member" };
    await expect(setRoiGuardrail(member, { minRoi: 3, maxRoi: 15 })).resolves.toBeTruthy();
  });
});

describe("use-case detail", () => {
  it("loads inputs/subtotals/totals and lists framework use cases", async () => {
    const f = await buildFixture({ seed: "ca6-detail" });
    const all = await listFrameworkUseCases(f.ctx);
    expect(all.length).toBe(2);

    const detail = await getUseCaseDetail(f.ctx, f.useCaseIds[0]!);
    expect(detail.calc.inputs.length).toBeGreaterThan(0);
    expect(detail.calc.subtotals.length).toBeGreaterThan(0);
    expect(detail.calc.totals.length).toBeGreaterThan(0);
  });
});
