/**
 * Shared HTTP + MCP error taxonomy (CA9). The transport-agnostic domain errors live in
 * `src/server/services/errors.ts`; THIS module maps them onto:
 *   - RFC 9457 `application/problem+json` for the REST surface, and
 *   - JSON-RPC / MCP error codes for the MCP surface.
 *
 * One mapping table, so a `NotFoundError` is a 404 everywhere and a cross-tenant id is a 404
 * (never a 403 existence oracle). Adapters call `toProblem()` / `problemResponse()` (REST) or
 * `toMcpError()` (MCP) and never string-match error messages.
 */

import { ServiceError, type ServiceErrorCode } from "./services/errors";

/** RFC 9457 problem document. `type` is a stable URN; `status` mirrors the HTTP status. */
export interface Problem {
  type: string;
  title: string;
  status: number;
  detail?: string;
  /** Machine-stable slug (e.g. "not_found", "insufficient_scope"). */
  code: string;
  /** Optional structured validation errors (Zod flatten shape). */
  errors?: unknown;
  /** For 409 idempotency / 429 throttling hints. */
  [k: string]: unknown;
}

const PROBLEM_BASE = "https://openvalue.dev/problems/";

/** ServiceError code → HTTP status. */
const STATUS_BY_CODE: Record<ServiceErrorCode, number> = {
  not_found: 404,
  forbidden: 403,
  validation: 422,
  conflict: 409,
  invariant: 409,
};

const TITLE_BY_CODE: Record<string, string> = {
  not_found: "Not Found",
  forbidden: "Forbidden",
  validation: "Unprocessable Entity",
  conflict: "Conflict",
  invariant: "Conflict",
  bad_request: "Bad Request",
  unauthorized: "Unauthorized",
  insufficient_scope: "Forbidden",
  rate_limited: "Too Many Requests",
  internal: "Internal Server Error",
};

/** A CA9-level auth error the REST/MCP boundary raises before reaching a service. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly extra?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

/** 401 — no/invalid credential. */
export const unauthorized = (detail = "authentication required") => new ApiError(401, "unauthorized", detail);
/** 403 — the token lacks the required scope. Names the missing scope (R12). */
export const insufficientScope = (required: string, held: string[] = []) =>
  new ApiError(403, "insufficient_scope", `missing required scope: ${required}`, {
    requiredScope: required,
    heldScopes: held,
  });
/** 400 — malformed request (bad JSON, bad cursor, missing header). */
export const badRequest = (detail: string) => new ApiError(400, "bad_request", detail);
/** 429 — rate limited. */
export const rateLimited = (detail = "rate limit exceeded", retryAfterSec?: number) =>
  new ApiError(429, "rate_limited", detail, retryAfterSec ? { retryAfter: retryAfterSec } : undefined);

/** Map ANY thrown error to a Problem document. Unknown errors collapse to a generic 500. */
export function toProblem(err: unknown): Problem {
  if (err instanceof ApiError) {
    return {
      type: PROBLEM_BASE + err.code,
      title: TITLE_BY_CODE[err.code] ?? "Error",
      status: err.status,
      code: err.code,
      detail: err.message,
      ...(err.extra ?? {}),
    };
  }
  if (err instanceof ServiceError) {
    const status = STATUS_BY_CODE[err.code] ?? 400;
    const problem: Problem = {
      type: PROBLEM_BASE + err.code,
      title: TITLE_BY_CODE[err.code] ?? "Error",
      status,
      code: err.code,
      detail: err.message,
    };
    if (err.details !== undefined) problem.errors = err.details;
    return problem;
  }
  return {
    type: PROBLEM_BASE + "internal",
    title: "Internal Server Error",
    status: 500,
    code: "internal",
    detail: "an unexpected error occurred",
  };
}

/** Version advertised in the `OpenValue-Version` header on every response. */
export const OPENVALUE_VERSION = "openvalue.v1";

/** Build a `application/problem+json` Response from any error. */
export function problemResponse(err: unknown): Response {
  const problem = toProblem(err);
  return new Response(JSON.stringify(problem), {
    status: problem.status,
    headers: {
      "content-type": "application/problem+json",
      "OpenValue-Version": OPENVALUE_VERSION,
    },
  });
}

// ── MCP / JSON-RPC error mapping ─────────────────────────────────────

/** JSON-RPC 2.0 reserved + MCP-conventional codes. */
export const JsonRpcCode = {
  ParseError: -32700,
  InvalidRequest: -32600,
  MethodNotFound: -32601,
  InvalidParams: -32602,
  InternalError: -32603,
} as const;

export interface McpErrorPayload {
  code: number;
  message: string;
  data?: Record<string, unknown>;
}

/**
 * Map an error to a JSON-RPC error object for the MCP transport. Scope failures carry the
 * MCP-standard `{ code: "insufficient_scope", requiredScope }` in `data` so a client can
 * name exactly which scope to request (R12).
 */
export function toMcpError(err: unknown): McpErrorPayload {
  if (err instanceof ApiError) {
    if (err.code === "insufficient_scope") {
      return {
        code: JsonRpcCode.InvalidRequest,
        message: err.message,
        data: { code: "insufficient_scope", requiredScope: err.extra?.requiredScope },
      };
    }
    if (err.code === "unauthorized") {
      return { code: JsonRpcCode.InvalidRequest, message: err.message, data: { code: "unauthorized" } };
    }
    return { code: JsonRpcCode.InvalidParams, message: err.message, data: { code: err.code } };
  }
  if (err instanceof ServiceError) {
    return {
      code: err.code === "validation" ? JsonRpcCode.InvalidParams : JsonRpcCode.InternalError,
      message: err.message,
      data: { code: err.code },
    };
  }
  return { code: JsonRpcCode.InternalError, message: "internal error", data: { code: "internal" } };
}
