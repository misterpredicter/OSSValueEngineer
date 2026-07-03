/**
 * Declarative MCP tool registry (CA9, blueprint §B.6). Each tool is a thin adapter over a
 * `src/server/services/*` function and DECLARES the scope it requires. The dispatcher
 * (`server.ts`) enforces that scope BEFORE the service call (R12) — an under-scoped caller gets
 * `insufficient_scope` naming the exact scope and the service is never reached.
 *
 * Naming is stable snake_case. The write set is the "wedge": real writes, default-off scopes.
 * `generate_value_hypothesis` is owned by CA11 (throws until implemented); the three
 * `*_edit`/`scenario_edit` tools have no backing service method in the MVP core and surface a
 * clear invariant error — they are registered (so `tools/list` matches §B.6 with correct scopes)
 * but not yet wired to a mutator.
 */

import { z, type ZodTypeAny } from "zod";
import type { AuthContext } from "../auth/types";
import { InvariantError } from "../services/errors";
import {
  listBusinessCases,
  getBusinessCase,
  createBusinessCase,
  transitionLifecycle,
  getFramework,
  listUseCases,
  instantiateUseCase,
  listGlobalInputs,
  linkInputToGlobal,
  createTemplateCalculation,
  convertCalculationToTracking,
  getValueSummary,
  listMeasurements,
  recordMeasurement,
  closeWon,
  generateValueHypothesis,
} from "../services";
import { getRuntime } from "../services/runtime";
import { pipelineAnalytics, useCaseAnalytics } from "./analyticsAdapter";

export interface McpTool<A = unknown> {
  name: string;
  scope: string;
  description: string;
  /** True for tools that mutate — used to advertise the write set + drive dryRun by the agent. */
  write: boolean;
  input: ZodTypeAny;
  run: (ctx: AuthContext, args: A) => Promise<unknown>;
}

function tool<S extends ZodTypeAny>(def: {
  name: string;
  scope: string;
  description: string;
  write: boolean;
  input: S;
  run: (ctx: AuthContext, args: z.infer<S>) => Promise<unknown>;
}): McpTool {
  return def as unknown as McpTool;
}

const notWired = (name: string) => async (): Promise<never> => {
  throw new InvariantError(`tool ${name} is registered but not backed by an MVP service mutator`);
};

async function readHypothesis(ctx: AuthContext, businessCaseId: string): Promise<unknown> {
  // Prove tenancy on the parent case first, then read the child hypothesis row.
  const bc = await getBusinessCase(ctx, businessCaseId);
  if (!bc) return null;
  return getRuntime().repo.findFirstChild("valueHypothesis", { businessCaseId });
}

export const MCP_TOOLS: McpTool[] = [
  // ── Read ───────────────────────────────────────────────────────────
  tool({
    name: "business_case_list",
    scope: "cases:read",
    description: "List business cases in the workspace.",
    write: false,
    input: z.object({}).passthrough(),
    run: (ctx) => listBusinessCases(ctx),
  }),
  tool({
    name: "business_case_get",
    scope: "cases:read",
    description: "Get a single business case by id.",
    write: false,
    input: z.object({ business_case_id: z.string().min(1) }),
    run: (ctx, a) => getBusinessCase(ctx, a.business_case_id),
  }),
  tool({
    name: "value_framework_get",
    scope: "framework:read",
    description: "Get the workspace value framework.",
    write: false,
    input: z.object({}).passthrough(),
    run: (ctx) => getFramework(ctx),
  }),
  tool({
    name: "use_case_list",
    scope: "framework:read",
    description: "List value-framework use cases.",
    write: false,
    input: z.object({}).passthrough(),
    run: (ctx) => listUseCases(ctx),
  }),
  tool({
    name: "global_input_list",
    scope: "framework:read",
    description: "List shared global inputs.",
    write: false,
    input: z.object({}).passthrough(),
    run: (ctx) => listGlobalInputs(ctx),
  }),
  tool({
    name: "value_hypothesis_get",
    scope: "cases:read",
    description: "Get the value hypothesis for a business case.",
    write: false,
    input: z.object({ business_case_id: z.string().min(1) }),
    run: (ctx, a) => readHypothesis(ctx, a.business_case_id),
  }),
  tool({
    name: "value_summary_get",
    scope: "cases:read",
    description: "Get the realized value summary for a scenario.",
    write: false,
    input: z.object({ scenario_id: z.string().min(1) }),
    run: (ctx, a) => getValueSummary(ctx, a.scenario_id),
  }),
  tool({
    name: "measurement_list",
    scope: "cases:read",
    description: "List measurements for a calc input.",
    write: false,
    input: z.object({ calc_input_id: z.string().min(1) }),
    run: (ctx, a) => listMeasurements(ctx, a.calc_input_id),
  }),
  tool({
    name: "pipeline_analytics_get",
    scope: "analytics:read",
    description: "Pipeline analytics rollup.",
    write: false,
    input: z.object({}).passthrough(),
    run: (ctx) => pipelineAnalytics(ctx),
  }),
  tool({
    name: "use_case_analytics_get",
    scope: "analytics:read",
    description: "Use-case analytics rollup.",
    write: false,
    input: z.object({}).passthrough(),
    // eslint-disable-next-line react-hooks/rules-of-hooks -- useCaseAnalytics is a domain service, not a React hook
    run: (ctx) => useCaseAnalytics(ctx),
  }),

  // ── Write (the wedge) ──────────────────────────────────────────────
  tool({
    name: "create_smart_business_case",
    scope: "cases:write",
    description: "Create a business case linked to an opportunity.",
    write: true,
    input: z.object({
      name: z.string().min(1),
      owner_user_id: z.string().min(1),
      opportunity_id: z.string().min(1),
      currency: z.string().length(3).optional(),
    }),
    run: (ctx, a) =>
      createBusinessCase(ctx, {
        name: a.name,
        ownerUserId: a.owner_user_id,
        opportunityId: a.opportunity_id,
        currency: a.currency,
      }),
  }),
  tool({
    name: "create_standalone_business_case",
    scope: "cases:write",
    description: "Create a standalone business case (no opportunity).",
    write: true,
    input: z.object({
      name: z.string().min(1),
      owner_user_id: z.string().min(1),
      currency: z.string().length(3).optional(),
    }),
    run: (ctx, a) => createBusinessCase(ctx, { name: a.name, ownerUserId: a.owner_user_id, currency: a.currency }),
  }),
  tool({
    name: "add_use_case_to_case",
    scope: "cases:write",
    description: "Instantiate a template use case onto a scenario as a card.",
    write: true,
    input: z.object({
      scenario_id: z.string().min(1),
      template_use_case_id: z.string().min(1),
      order: z.number().int().optional(),
    }),
    run: (ctx, a) =>
      instantiateUseCase(ctx, { scenarioId: a.scenario_id, templateUseCaseId: a.template_use_case_id, order: a.order }),
  }),
  tool({
    name: "business_case_update",
    scope: "cases:write",
    description: "Advance a business case through its lifecycle.",
    write: true,
    input: z.object({
      business_case_id: z.string().min(1),
      to: z.enum(["draft", "editing", "saved", "shared", "closed_won", "realization_active", "renewal", "closed_lost", "archived"]),
    }),
    run: (ctx, a) => transitionLifecycle(ctx, { businessCaseId: a.business_case_id, to: a.to }),
  }),
  tool({
    name: "calculation_build",
    scope: "cases:write",
    description: "Build a template calculation (inputs → subtotal → total).",
    write: true,
    input: z.object({}).passthrough(),
    run: (ctx, a) => createTemplateCalculation(ctx, a as never),
  }),
  tool({
    name: "calculation_edit",
    scope: "cases:write",
    description: "Edit an existing calculation.",
    write: true,
    input: z.object({}).passthrough(),
    run: notWired("calculation_edit"),
  }),
  tool({
    name: "input_edit",
    scope: "cases:write",
    description: "Edit a calc input value.",
    write: true,
    input: z.object({}).passthrough(),
    run: notWired("input_edit"),
  }),
  tool({
    name: "input_link_global",
    scope: "cases:write",
    description: "Link a calc input to a shared global input.",
    write: true,
    input: z.object({ calc_input_id: z.string().min(1), global_input_id: z.string().min(1) }),
    run: (ctx, a) => linkInputToGlobal(ctx, { calcInputId: a.calc_input_id, globalInputId: a.global_input_id }),
  }),
  tool({
    name: "scenario_edit",
    scope: "cases:write",
    description: "Edit scenario metadata.",
    write: true,
    input: z.object({}).passthrough(),
    run: notWired("scenario_edit"),
  }),
  tool({
    name: "generate_value_hypothesis",
    scope: "cases:write",
    description: "Generate a value hypothesis for a business case (CA11).",
    write: true,
    input: z.object({ business_case_id: z.string().min(1), template_kind: z.string().optional() }),
    run: (ctx, a) => generateValueHypothesis(ctx, { businessCaseId: a.business_case_id, templateKind: a.template_kind }),
  }),
  tool({
    name: "close_won",
    scope: "cases:write",
    description: "Close-won a case and open its realization scenario.",
    write: true,
    input: z.object({ business_case_id: z.string().min(1) }),
    run: (ctx, a) => closeWon(ctx, { businessCaseId: a.business_case_id } as never),
  }),
  tool({
    name: "convert_calculation",
    scope: "metrics:write",
    description: "Convert an estimate calculation to actuals tracking (one-way).",
    write: true,
    input: z.object({}).passthrough(),
    run: (ctx, a) => convertCalculationToTracking(ctx, a as never),
  }),
  tool({
    name: "measurement_record",
    scope: "metrics:write",
    description: "Record a monthly measurement for a tracked calc input.",
    write: true,
    input: z.object({
      calc_input_id: z.string().min(1),
      month: z.string(),
      value: z.number(),
      source: z.enum(["manual", "csv", "warehouse", "customer_reported"]).optional(),
    }),
    run: (ctx, a) =>
      recordMeasurement(ctx, { calcInputId: a.calc_input_id, month: a.month, value: a.value, source: a.source }),
  }),
];

export const TOOLS_BY_NAME: Map<string, McpTool> = new Map(MCP_TOOLS.map((t) => [t.name, t]));

/** The `tools/list` inventory shape: name, description, required scope, JSON input schema stub. */
export function toolListing(): Array<{ name: string; description: string; scope: string; write: boolean }> {
  return MCP_TOOLS.map((t) => ({ name: t.name, description: t.description, scope: t.scope, write: t.write }));
}
