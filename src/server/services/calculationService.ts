/**
 * calculationService — TEMPLATE calculation authoring (inputs/subtotals/totals with AST
 * payloads) and the one-way `convertCalculationToTracking` estimate→actual mechanic.
 *
 * AST validation here is SHAPE-ONLY (`assertValidAst`): allowed node kinds/ops/functions and
 * bounded depth. Deep validation (reference existence, cycle detection, evaluation) is CA4's
 * engine — INTEGRATION POINT: once `src/server/formula/validate` exists, call it here before
 * persisting. See astShape.ts.
 */

import { z } from "zod";
import { runMutation } from "./kernel";
import { can, type AuthContext } from "../auth/types";
import { ForbiddenError, InvariantError, NotFoundError } from "./errors";
import { getRuntime } from "./runtime";
import { assertValidAst, collectRefs, renameRef, type AstNode } from "./astShape";
import { validateCalc } from "../formula/validate";
import { FormulaError } from "../formula/errors";

// ── shape of an authored template calc ───────────────────────────────
const astSchema: z.ZodType<AstNode> = z.custom<AstNode>((v) => {
  try {
    assertValidAst(v);
    return true;
  } catch {
    return false;
  }
}, "invalid formula AST");

const inputSpec = z.object({
  refName: z.string().min(1),
  displayName: z.string().min(1),
  type: z.enum(["Number", "Currency", "Percentage", "Duration", "Text"]),
  unit: z.string().optional(),
  defaultValue: z.number().optional(),
  highlighted: z.boolean().optional(),
  valueNumber: z.number().optional(),
  valueMinor: z.number().int().optional(),
  category: z.enum(["ReadilyAvailable", "Internal", "ImprovementMetric"]).optional(),
  valueMode: z.enum(["constant", "timeseries"]).optional(),
  globalInputId: z.string().optional(),
  distributionPct: z.number().optional(),
  source: z.string().optional(),
  assumption: z.boolean().optional(),
});
const subtotalSpec = z.object({
  name: z.string().min(1),
  refName: z.string().min(1),
  ast: astSchema,
  isPrimary: z.boolean().optional(),
});
const totalSpec = z.object({
  name: z.string().min(1),
  refName: z.string().min(1),
  ast: astSchema,
  shownOnCard: z.boolean().optional(),
});

const createSchema = z.object({
  useCaseId: z.string().min(1),
  name: z.string().min(1),
  inputs: z.array(inputSpec).default([]),
  subtotals: z.array(subtotalSpec).default([]),
  totals: z.array(totalSpec).default([]),
});
export type CreateCalculationArgs = z.infer<typeof createSchema>;

interface FrameworkRow {
  id: string;
}
interface UseCaseTemplateRow {
  id: string;
  frameworkId: string;
}
export interface CalculationRow {
  id: string;
  workspaceId: string;
  useCaseId: string | null;
  useCaseCardId: string | null;
  name: string;
  mode: string;
}

export async function createTemplateCalculation(ctx: AuthContext, args: CreateCalculationArgs) {
  return runMutation<CreateCalculationArgs, CalculationRow>({
    ctx,
    permission: "edit",
    action: "calculation.create",
    auditObjectType: "Calculation",
    schema: createSchema,
    rawArgs: args,
    mutate: async (tx, a, rt) => {
      const fw = await tx.findFirst<FrameworkRow>("ValueFramework", ctx.workspaceId);
      if (!fw) throw new NotFoundError("ValueFramework");
      const template = await tx.findFirstChild<UseCaseTemplateRow>("UseCaseTemplate", { id: a.useCaseId, frameworkId: fw.id });
      if (!template) throw new NotFoundError("UseCaseTemplate", a.useCaseId);

      // Deep formula validation (CA4): resolve every ref (input → subtotal → global), reject
      // ambiguity, unknown refs, and dependency cycles across subtotals/totals. The AST shape
      // was already checked by the Zod `astSchema`; this is the semantic gate before persisting.
      const globals = await tx.findMany<{ name: string }>("GlobalInput", ctx.workspaceId);
      try {
        validateCalc({
          inputRefs: a.inputs.map((i) => i.refName),
          subtotals: a.subtotals.map((s) => ({ refName: s.refName, ast: s.ast })),
          totals: a.totals.map((t) => ({ refName: t.refName, ast: t.ast })),
          globalNames: globals.map((g) => g.name),
        });
      } catch (e) {
        if (e instanceof FormulaError) throw new InvariantError(`formula validation failed: ${e.message}`);
        throw e;
      }

      const calcId = rt.idGen.next();
      const calc = await tx.create<CalculationRow>("Calculation", ctx.workspaceId, {
        id: calcId,
        useCaseId: template.id,
        name: a.name,
        mode: "projection",
      });

      for (const st of a.subtotals) {
        await tx.createChild("Subtotal", {
          id: rt.idGen.next(),
          calculationId: calcId,
          name: st.name,
          refName: st.refName,
          ast: st.ast,
          isPrimary: st.isPrimary ?? false,
        });
      }
      for (const tt of a.totals) {
        await tx.createChild("Total", {
          id: rt.idGen.next(),
          calculationId: calcId,
          name: tt.name,
          refName: tt.refName,
          ast: tt.ast,
          shownOnCard: tt.shownOnCard ?? true,
        });
      }
      for (const inp of a.inputs) {
        await tx.create("CalcInput", ctx.workspaceId, {
          id: rt.idGen.next(),
          calculationId: calcId,
          refName: inp.refName,
          displayName: inp.displayName,
          type: inp.type,
          unit: inp.unit ?? null,
          defaultValue: inp.defaultValue ?? null,
          highlighted: inp.highlighted ?? false,
          category: inp.category ?? null,
          valueNumber: inp.valueNumber ?? null,
          valueMinor: inp.valueMinor ?? null,
          valueMode: inp.valueMode ?? "constant",
          globalInputId: inp.globalInputId ?? null,
          distributionPct: inp.distributionPct ?? null,
          source: inp.source ?? null,
          assumption: inp.assumption ?? false,
        });
      }

      return {
        result: calc,
        objectId: calcId,
        events: [{ type: "calculation.created", entityType: "Calculation", entityId: calcId, payload: { useCaseId: template.id } }],
      };
    },
  }) as Promise<CalculationRow>;
}

// ── one-way estimate → actual conversion ─────────────────────────────
const convertSchema = z.object({
  calculationId: z.string().min(1),
  /** Which projected input becomes the tracked baseline; defaults to the highlighted input, else the first. */
  improvementInputRefName: z.string().min(1).optional(),
});
export type ConvertCalculationArgs = z.infer<typeof convertSchema>;

interface InputRow {
  id: string;
  refName: string;
  displayName: string;
  type: string;
  unit: string | null;
  valueNumber: number | null;
  valueMinor: number | null;
  valueMode: string;
  highlighted: boolean;
}
interface SubtotalRow {
  id: string;
  refName: string;
  ast: unknown;
  isPrimary: boolean;
}
interface TotalRow {
  id: string;
  refName: string;
  ast: unknown;
}

export interface ConversionResult {
  calculationId: string;
  baselineInputId: string;
  improvementInputId: string;
  improvementRefName: string;
}

/**
 * One-way: freeze the projection snapshot, keep the baseline immutable, create an
 * `ImprovementMetric` timeseries input, and repoint every subtotal AND total AST that reads the
 * driver at it. A second call is rejected (mode is already `tracking`).
 */
export async function convertCalculationToTracking(ctx: AuthContext, args: ConvertCalculationArgs) {
  return runMutation<ConvertCalculationArgs, ConversionResult>({
    ctx,
    permission: "edit",
    action: "calculation.convert_to_tracking",
    auditObjectType: "Calculation",
    schema: convertSchema,
    rawArgs: args,
    object: { type: "Calculation", id: args.calculationId },
    mutate: async (tx, a, rt) => {
      const calc = await tx.findByIdOrThrow<CalculationRow>("Calculation", ctx.workspaceId, a.calculationId);
      if (calc.mode !== "projection") {
        throw new InvariantError(`calculation ${calc.id} is already converted (mode=${calc.mode}); conversion is one-way`);
      }

      const inputs = await tx.findMany<InputRow>("CalcInput", ctx.workspaceId, { calculationId: calc.id });
      if (inputs.length === 0) throw new InvariantError("cannot convert a calculation with no inputs");

      const driver =
        (a.improvementInputRefName ? inputs.find((i) => i.refName === a.improvementInputRefName) : undefined) ??
        inputs.find((i) => i.highlighted) ??
        inputs[0]!;

      // freeze projection snapshot + keep baseline immutable (rename + lock)
      await tx.updateChild("CalcInput", { id: driver.id }, {
        displayName: `${driver.displayName} (baseline)`,
        locked: true,
        projectionSnapshotJson: {
          projectedValueNumber: driver.valueNumber,
          projectedValueMinor: driver.valueMinor,
          valueMode: driver.valueMode,
        },
      });

      // create the ImprovementMetric timeseries input measurements attach to. Carry the driver's
      // `type` and `unit` so the measurement write path (measurementService) knows to normalize
      // a Currency actual to minor units — matching the minor-unit frozen baseline the estimated
      // spine reads (B2). Without this a $5,000 actual would be stored as 5000, 100x off 500000.
      const improvementRefName = `${driver.refName}_actual`;
      const improvementId = rt.idGen.next();
      await tx.create("CalcInput", ctx.workspaceId, {
        id: improvementId,
        calculationId: calc.id,
        refName: improvementRefName,
        displayName: `${driver.displayName} (actual)`,
        type: driver.type,
        unit: driver.unit,
        category: "ImprovementMetric",
        valueMode: "timeseries",
      });

      // Repoint the baseline ref → actual ref across EVERY subtotal AND total AST (B3), not just
      // the primary subtotal: any subtotal or total that reads the driver directly must now read
      // the tracked actual, or that value stream would silently keep reporting the frozen baseline.
      const subtotals = await tx.findManyChild<SubtotalRow>("Subtotal", { calculationId: calc.id });
      for (const st of subtotals) {
        const ast = st.ast as AstNode;
        if (!collectRefs(ast).includes(driver.refName)) continue;
        await tx.updateChild("Subtotal", { id: st.id }, { ast: renameRef(ast, driver.refName, improvementRefName) });
      }
      const totals = await tx.findManyChild<TotalRow>("Total", { calculationId: calc.id });
      for (const tt of totals) {
        const ast = tt.ast as AstNode;
        if (!collectRefs(ast).includes(driver.refName)) continue;
        await tx.updateChild("Total", { id: tt.id }, { ast: renameRef(ast, driver.refName, improvementRefName) });
      }

      // flip the calc into tracking mode
      await tx.updateById("Calculation", ctx.workspaceId, calc.id, { mode: "tracking" });

      return {
        result: { calculationId: calc.id, baselineInputId: driver.id, improvementInputId: improvementId, improvementRefName },
        objectId: calc.id,
        events: [{ type: "calculation.converted", entityType: "Calculation", entityId: calc.id, payload: { improvementRefName } }],
      };
    },
  }) as Promise<ConversionResult>;
}

/** Read helper: a calculation by id (tenant-scoped). */
export async function getCalculation(ctx: AuthContext, calculationId: string): Promise<CalculationRow | null> {
  if (!can(ctx, "view")) throw new ForbiddenError("view", "Calculation");
  return getRuntime().repo.findById<CalculationRow>("Calculation", ctx.workspaceId, calculationId);
}
