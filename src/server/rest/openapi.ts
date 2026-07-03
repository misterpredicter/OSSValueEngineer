/**
 * Typed route registry → OpenAPI 3.1 document (CA9). The registry is the single source of
 * truth for the REST surface: `GET /api/v1/openapi.json` renders it, and the acceptance test
 * asserts every blueprint §B.5 route is present. Hand-rolled (no codegen dependency) — each
 * entry is a typed `RouteDef`, and `buildOpenApiDocument()` folds them into paths + a shared
 * problem+json error schema.
 */

import { OPENVALUE_VERSION } from "../errors";

export interface RouteDef {
  method: "GET" | "POST" | "PATCH" | "DELETE";
  /** OpenAPI path, e.g. `/business-cases/{id}`. Prefixed with `/api/v1` in the doc servers. */
  path: string;
  operationId: string;
  summary: string;
  /** Scope required to call it (documentation + the security requirement). */
  scope?: string;
  /** True if the route honors `Idempotency-Key`. */
  idempotent?: boolean;
  /** True if the route is cursor-paginated. */
  paginated?: boolean;
}

/**
 * The full §B.5 surface. Every resource + sub-resource is registered so the OpenAPI doc is
 * complete even where a physical Next route handler is a thin passthrough or a later wave adds
 * depth. Ordering is stable for byte-stable doc output.
 */
export const ROUTE_REGISTRY: RouteDef[] = [
  { method: "GET", path: "/business-cases", operationId: "listBusinessCases", summary: "List business cases", scope: "cases:read", paginated: true },
  { method: "POST", path: "/business-cases", operationId: "createBusinessCase", summary: "Create a business case", scope: "cases:write", idempotent: true },
  { method: "GET", path: "/business-cases/{id}", operationId: "getBusinessCase", summary: "Get a business case", scope: "cases:read" },
  { method: "PATCH", path: "/business-cases/{id}", operationId: "updateBusinessCase", summary: "Update a business case", scope: "cases:write", idempotent: true },
  { method: "GET", path: "/business-cases/{id}/scenarios", operationId: "listScenarios", summary: "List scenarios for a case", scope: "cases:read", paginated: true },
  { method: "GET", path: "/business-cases/{id}/cards", operationId: "listCards", summary: "List use-case cards", scope: "cases:read" },
  { method: "GET", path: "/business-cases/{id}/value-hypothesis", operationId: "getValueHypothesis", summary: "Get the value hypothesis", scope: "cases:read" },
  { method: "POST", path: "/business-cases/{id}/close-won", operationId: "closeWon", summary: "Close-won and open realization", scope: "cases:write", idempotent: true },
  { method: "POST", path: "/business-cases/{id}/share", operationId: "createShare", summary: "Create a share link (UI-only in MVP)", scope: "collab:write", idempotent: true },
  { method: "POST", path: "/business-cases/{id}/export", operationId: "exportBusinessCase", summary: "Export a business case (json|csv|md)", scope: "export:write", idempotent: true },
  { method: "POST", path: "/business-cases/{id}/export/slides", operationId: "exportSlides", summary: "Export slides (stubbed)", scope: "export:write" },
  { method: "GET", path: "/scenarios/{id}", operationId: "getScenario", summary: "Get a scenario", scope: "cases:read" },
  { method: "POST", path: "/scenarios/{id}/investment", operationId: "setInvestment", summary: "Set scenario investment", scope: "cases:write", idempotent: true },
  { method: "POST", path: "/scenarios/{id}/convert-calculation", operationId: "convertCalculation", summary: "Convert an estimate calc to tracking", scope: "metrics:write", idempotent: true },
  { method: "GET", path: "/scenarios/{id}/measurements", operationId: "listMeasurements", summary: "List measurements", scope: "cases:read", paginated: true },
  { method: "POST", path: "/scenarios/{id}/measurements", operationId: "recordMeasurement", summary: "Record a measurement", scope: "metrics:write", idempotent: true },
  { method: "GET", path: "/scenarios/{id}/value-summary", operationId: "getValueSummary", summary: "Get the value summary", scope: "cases:read" },
  { method: "GET", path: "/value-frameworks", operationId: "listValueFrameworks", summary: "List value frameworks", scope: "framework:read", paginated: true },
  { method: "GET", path: "/value-frameworks/{id}/use-cases", operationId: "listUseCases", summary: "List use cases", scope: "framework:read" },
  { method: "GET", path: "/global-inputs", operationId: "listGlobalInputs", summary: "List global inputs", scope: "framework:read" },
  { method: "GET", path: "/roi-guardrail", operationId: "getRoiGuardrail", summary: "Get the ROI guardrail", scope: "framework:read" },
  { method: "GET", path: "/accounts", operationId: "listAccounts", summary: "List accounts", scope: "cases:read", paginated: true },
  { method: "POST", path: "/accounts/{id}/metrics", operationId: "ingestMetrics", summary: "Ingest account metrics", scope: "metrics:write", idempotent: true },
  { method: "GET", path: "/analytics/pipeline", operationId: "getPipelineAnalytics", summary: "Pipeline analytics rollup", scope: "analytics:read" },
  { method: "GET", path: "/analytics/use-cases", operationId: "getUseCaseAnalytics", summary: "Use-case analytics rollup", scope: "analytics:read" },
  { method: "GET", path: "/exports/{id}", operationId: "getExport", summary: "Get export job status", scope: "export:read" },
  { method: "GET", path: "/webhooks", operationId: "listWebhooks", summary: "List webhook endpoints", scope: "webhooks:admin", paginated: true },
  { method: "POST", path: "/webhooks", operationId: "createWebhook", summary: "Register a webhook endpoint", scope: "webhooks:admin", idempotent: true },
  { method: "DELETE", path: "/webhooks/{id}", operationId: "deleteWebhook", summary: "Delete a webhook endpoint", scope: "webhooks:admin" },
  { method: "GET", path: "/mcp-connections", operationId: "listMcpConnections", summary: "List BYOM connections", scope: "mcp:admin" },
  { method: "GET", path: "/audit", operationId: "listAudit", summary: "List audit events", scope: "admin:*", paginated: true },
  { method: "GET", path: "/integrations", operationId: "listIntegrations", summary: "List integrations", scope: "crm:read" },
  { method: "GET", path: "/sync-runs", operationId: "listSyncRuns", summary: "List sync runs", scope: "crm:read", paginated: true },
];

const PROBLEM_SCHEMA = {
  type: "object",
  required: ["type", "title", "status", "code"],
  properties: {
    type: { type: "string", format: "uri" },
    title: { type: "string" },
    status: { type: "integer" },
    code: { type: "string" },
    detail: { type: "string" },
    errors: {},
  },
} as const;

const PROBLEM_RESPONSES = {
  "400": problemRef("Bad request"),
  "401": problemRef("Unauthorized"),
  "403": problemRef("Forbidden / insufficient scope"),
  "404": problemRef("Not found"),
  "409": problemRef("Conflict"),
  "422": problemRef("Validation error"),
  "429": problemRef("Rate limited"),
};

function problemRef(description: string) {
  return {
    description,
    content: { "application/problem+json": { schema: { $ref: "#/components/schemas/Problem" } } },
  };
}

/** Fold the registry into an OpenAPI 3.1 document. Deterministic output (stable ordering). */
export function buildOpenApiDocument(): Record<string, unknown> {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const r of ROUTE_REGISTRY) {
    const p = (paths[r.path] ??= {});
    const parameters: unknown[] = [];
    if (r.path.includes("{id}")) {
      parameters.push({ name: "id", in: "path", required: true, schema: { type: "string" } });
    }
    if (r.paginated) {
      parameters.push(
        { name: "cursor", in: "query", required: false, schema: { type: "string" } },
        { name: "limit", in: "query", required: false, schema: { type: "integer", minimum: 1, maximum: 100, default: 25 } },
      );
    }
    if (r.idempotent) {
      parameters.push({ name: "Idempotency-Key", in: "header", required: false, schema: { type: "string" } });
    }
    p[r.method.toLowerCase()] = {
      operationId: r.operationId,
      summary: r.summary,
      ...(parameters.length ? { parameters } : {}),
      ...(r.scope ? { security: [{ bearerAuth: [r.scope] }] } : {}),
      responses: {
        "200": { description: "Success" },
        ...PROBLEM_RESPONSES,
      },
    };
  }

  return {
    openapi: "3.1.0",
    info: { title: "OpenValue API", version: OPENVALUE_VERSION, description: "OpenValue Value Intelligence REST API." },
    servers: [{ url: "/api/v1" }],
    components: {
      securitySchemes: {
        bearerAuth: { type: "http", scheme: "bearer", bearerFormat: "ov_pat" },
      },
      schemas: { Problem: PROBLEM_SCHEMA },
    },
    security: [{ bearerAuth: [] }],
    paths,
  };
}
