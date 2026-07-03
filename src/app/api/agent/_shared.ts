/**
 * Shared helpers for the /api/agent route handlers (CA11). Every handler builds an AuthContext
 * from the request at the boundary (via CA2's buildAuthContext) with surface `agent`, then calls
 * agentService — the SAME service layer the REST/MCP/UI transports use (R2). Errors map to a small
 * problem shape; the service layer is the sole authority for tenancy + permissions.
 */

import { buildAuthContext } from "@/server/auth/context";
import { getRuntime } from "@/server/services/runtime";
import { ServiceError } from "@/server/services/errors";
import type { AuthContext } from "@/server/auth/types";

export async function contextFromRequest(req: Request): Promise<AuthContext | null> {
  const rt = getRuntime();
  return buildAuthContext(req, "agent", { repo: rt.repo, clock: rt.clock });
}

const STATUS: Record<string, number> = {
  not_found: 404,
  forbidden: 403,
  validation: 422,
  conflict: 409,
  invariant: 409,
};

export function errorResponse(err: unknown): Response {
  if (err instanceof ServiceError) {
    return Response.json(
      { type: `about:blank#${err.code}`, title: err.code, detail: err.message },
      { status: STATUS[err.code] ?? 400 },
    );
  }
  const message = err instanceof Error ? err.message : "internal error";
  return Response.json({ type: "about:blank#internal", title: "internal_error", detail: message }, { status: 500 });
}

export function unauthorized(): Response {
  return Response.json({ type: "about:blank#unauthorized", title: "unauthorized", detail: "authentication required" }, { status: 401 });
}
