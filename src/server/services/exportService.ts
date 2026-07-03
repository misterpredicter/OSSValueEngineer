/**
 * exportService (CA9) — real JSON / CSV / Markdown export of a business case + its realization
 * value summary; `slides` is explicitly stubbed. Every export is BYTE-STABLE for a given data
 * snapshot: rows are gathered in a fixed order (id-sorted), money stays in integer minor units,
 * and JSON is emitted via the canonical serializer so two runs over identical seed data produce
 * identical bytes (the CA9 export byte-stability acceptance).
 *
 * Reads only — gated by `can(view)`. Writes an `ExportJob` row for audit/status, but the payload
 * itself is computed synchronously and returned to the caller.
 */

import { z } from "zod";
import { canonicalize } from "@/lib/canonicalize";
import { can, type AuthContext } from "../auth/types";
import { getRuntime } from "./runtime";
import { ForbiddenError, NotFoundError, ValidationError } from "./errors";

export const EXPORT_FORMATS = ["json", "csv", "md", "slides"] as const;
export type ExportFormat = (typeof EXPORT_FORMATS)[number];

const argsSchema = z.object({
  businessCaseId: z.string().min(1),
  format: z.enum(EXPORT_FORMATS),
});
export type ExportArgs = z.infer<typeof argsSchema>;

export interface ExportResult {
  format: ExportFormat;
  status: "done" | "stubbed";
  contentType: string;
  filename: string;
  body: string;
  exportJobId: string | null;
  rowCount: number;
}

interface BusinessCaseRow {
  id: string;
  name: string;
  currency: string;
  contractLengthMonths: number;
  lifecycle: string;
  levelOfDetail: string;
}
interface ScenarioRow {
  id: string;
  businessCaseId: string;
  name: string;
  kind: string;
  isRealization: boolean;
}
interface ValueSummaryRow {
  scenarioId: string;
  realizedToDateMinor: number;
  estimatedToDateMinor: number;
  perUseCaseJson: unknown;
}

interface Gathered {
  businessCase: BusinessCaseRow;
  scenarios: ScenarioRow[];
  summaries: ValueSummaryRow[];
}

async function gather(ctx: AuthContext, businessCaseId: string): Promise<Gathered> {
  const repo = getRuntime().repo;
  const businessCase = await repo.findById<BusinessCaseRow>("BusinessCase", ctx.workspaceId, businessCaseId);
  if (!businessCase) throw new NotFoundError("BusinessCase", businessCaseId);
  const scenarios = (await repo.findMany<ScenarioRow>("Scenario", ctx.workspaceId, { businessCaseId }, {})).sort(
    (a, b) => a.id.localeCompare(b.id),
  );
  const summaries: ValueSummaryRow[] = [];
  for (const s of scenarios) {
    const vs = await repo.findFirstChild<ValueSummaryRow>("ValueSummary", { scenarioId: s.id });
    if (vs) summaries.push(vs);
  }
  summaries.sort((a, b) => a.scenarioId.localeCompare(b.scenarioId));
  return { businessCase, scenarios, summaries };
}

/**
 * Project to a curated, STABLE shape: explicit fields only, so wall-clock `createdAt`/`updatedAt`/
 * `computedAt` (Prisma-managed, non-deterministic) never enter the export and byte-stability holds.
 */
function stableShape(g: Gathered) {
  const bc = g.businessCase;
  return {
    businessCase: {
      id: bc.id,
      name: bc.name,
      currency: bc.currency,
      contractLengthMonths: bc.contractLengthMonths,
      lifecycle: bc.lifecycle,
      levelOfDetail: bc.levelOfDetail,
    },
    scenarios: g.scenarios.map((s) => ({ id: s.id, businessCaseId: s.businessCaseId, name: s.name, kind: s.kind, isRealization: s.isRealization })),
    valueSummaries: g.summaries.map((v) => ({
      scenarioId: v.scenarioId,
      realizedToDateMinor: v.realizedToDateMinor,
      estimatedToDateMinor: v.estimatedToDateMinor,
      perUseCase: v.perUseCaseJson,
    })),
  };
}

function buildJson(g: Gathered): string {
  // canonicalize sorts object keys → identical bytes across runs.
  return canonicalize(stableShape(g));
}

function csvCell(v: unknown): string {
  const s = v == null ? "" : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function buildCsv(g: Gathered): { body: string; rows: number } {
  const lines: string[] = [];
  lines.push(["scenarioId", "scenarioName", "kind", "isRealization", "realizedToDateMinor", "estimatedToDateMinor"].join(","));
  let rows = 0;
  for (const s of g.scenarios) {
    const vs = g.summaries.find((x) => x.scenarioId === s.id);
    lines.push(
      [
        csvCell(s.id),
        csvCell(s.name),
        csvCell(s.kind),
        csvCell(s.isRealization),
        csvCell(vs?.realizedToDateMinor ?? 0),
        csvCell(vs?.estimatedToDateMinor ?? 0),
      ].join(","),
    );
    rows += 1;
  }
  return { body: lines.join("\n") + "\n", rows };
}

function buildMarkdown(g: Gathered): string {
  const bc = g.businessCase;
  const out: string[] = [];
  out.push(`# ${bc.name}`);
  out.push("");
  out.push(`- Currency: ${bc.currency}`);
  out.push(`- Contract length (months): ${bc.contractLengthMonths}`);
  out.push(`- Status: ${bc.lifecycle}`);
  out.push("");
  out.push("## Scenarios");
  out.push("");
  out.push("| Scenario | Kind | Realization | Realized (minor) | Estimated (minor) |");
  out.push("| --- | --- | --- | --- | --- |");
  for (const s of g.scenarios) {
    const vs = g.summaries.find((x) => x.scenarioId === s.id);
    out.push(
      `| ${s.name} | ${s.kind} | ${s.isRealization ? "yes" : "no"} | ${vs?.realizedToDateMinor ?? 0} | ${vs?.estimatedToDateMinor ?? 0} |`,
    );
  }
  return out.join("\n") + "\n";
}

const CONTENT_TYPE: Record<ExportFormat, string> = {
  json: "application/json",
  csv: "text/csv",
  md: "text/markdown",
  slides: "application/json",
};

/**
 * Export a business case. `slides` returns `{status:"stubbed"}` (C12) without touching data;
 * the other three are computed real and recorded as a completed `ExportJob`.
 */
export async function exportBusinessCase(ctx: AuthContext, rawArgs: ExportArgs): Promise<ExportResult> {
  if (!can(ctx, "view", { type: "BusinessCase", id: rawArgs.businessCaseId })) {
    // Fall back to the org-role floor check (view is broadly granted); if that also fails, deny.
    if (!can(ctx, "view")) throw new ForbiddenError("view", "BusinessCase");
  }
  const parsed = argsSchema.safeParse(rawArgs);
  if (!parsed.success) throw new ValidationError("invalid export args", parsed.error.flatten());
  const { businessCaseId, format } = parsed.data;

  if (format === "slides") {
    return {
      format,
      status: "stubbed",
      contentType: CONTENT_TYPE.slides,
      filename: `business-case-${businessCaseId}.slides.json`,
      body: JSON.stringify({ status: "stubbed" }),
      exportJobId: null,
      rowCount: 0,
    };
  }

  const g = await gather(ctx, businessCaseId);
  let body: string;
  let rowCount = g.scenarios.length;
  if (format === "json") body = buildJson(g);
  else if (format === "csv") {
    const r = buildCsv(g);
    body = r.body;
    rowCount = r.rows;
  } else body = buildMarkdown(g);

  const rt = getRuntime();
  const jobId = rt.idGen.next();
  await rt.repo.create("ExportJob", ctx.workspaceId, {
    id: jobId,
    businessCaseId,
    format,
    status: "done",
    requestedBy: ctx.principal.id,
    rowCount,
  });

  return {
    format,
    status: "done",
    contentType: CONTENT_TYPE[format],
    filename: `business-case-${businessCaseId}.${format}`,
    body,
    exportJobId: jobId,
    rowCount,
  };
}

/** Read an export job's status (export:read). */
export async function getExportJob(ctx: AuthContext, id: string) {
  if (!can(ctx, "view")) throw new ForbiddenError("view", "ExportJob");
  const row = await getRuntime().repo.findById("ExportJob", ctx.workspaceId, id);
  if (!row) throw new NotFoundError("ExportJob", id);
  return row;
}
