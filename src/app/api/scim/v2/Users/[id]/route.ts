/**
 * SCIM 2.0 single-User endpoint (CA2 stub). `DELETE` and `PATCH {active:false}` both deprovision:
 * the user is SUSPENDED and ALL their tokens + sessions are revoked immediately (so a stolen
 * session or PAT stops resolving the instant the IdP disables the account). A cross-tenant /
 * unknown id returns 404 — never 403 (no existence oracle).
 */

import { getRuntime } from "@/server/services/runtime";
import {
  authenticateScim,
  makeScimTokenResolver,
  scimSuspendUser,
} from "@/server/auth/scim";

function unauthorized(): Response {
  return Response.json({ status: "401", detail: "invalid token" }, { status: 401 });
}

async function resolveWorkspace(req: Request): Promise<string | null> {
  const rt = getRuntime();
  return authenticateScim(req.headers.get("authorization"), makeScimTokenResolver(rt.repo));
}

export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  const workspaceId = await resolveWorkspace(req);
  if (!workspaceId) return unauthorized();
  const { id } = await ctx.params;
  const rt = getRuntime();
  const res = await scimSuspendUser(workspaceId, id, { repo: rt.repo, clock: rt.clock, idGen: rt.idGen });
  if (res.status === 404) return Response.json({ status: "404", detail: "not found" }, { status: 404 });
  return new Response(null, { status: 204 });
}

export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  const workspaceId = await resolveWorkspace(req);
  if (!workspaceId) return unauthorized();
  const { id } = await ctx.params;
  let body: { Operations?: Array<{ op?: string; path?: string; value?: unknown }> };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return Response.json({ status: "400", detail: "invalid JSON" }, { status: 400 });
  }
  // Only the deactivation operation is honored in the stub.
  const deactivate = (body.Operations ?? []).some(
    (op) =>
      (op.path === "active" && op.value === false) ||
      (typeof op.value === "object" && op.value !== null && (op.value as { active?: boolean }).active === false),
  );
  if (!deactivate) {
    return Response.json({ status: "400", detail: "only active:false is supported in the stub" }, { status: 400 });
  }
  const rt = getRuntime();
  const res = await scimSuspendUser(workspaceId, id, { repo: rt.repo, clock: rt.clock, idGen: rt.idGen });
  if (res.status === 404) return Response.json({ status: "404", detail: "not found" }, { status: 404 });
  return new Response(null, { status: 204 });
}
