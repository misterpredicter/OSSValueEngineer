/**
 * SCIM 2.0 Users collection endpoint (CA2 stub). `GET` lists provisioned users; `POST` JIT-creates
 * one at the default org role. Authenticated by a hashed per-workspace provisioning bearer
 * (`scimTokenForWorkspace`) — the token IS the tenant proof, so no tenant selector is read from the
 * body or a forgeable header. Real IdP provisioning is EE (docs/sso-real.md).
 */

import { getRuntime } from "@/server/services/runtime";
import {
  authenticateScim,
  makeScimTokenResolver,
  scimCreateUser,
  scimListUsers,
  toScimUser,
} from "@/server/auth/scim";

function unauthorized(): Response {
  return Response.json(
    { schemas: ["urn:ietf:params:scim:api:messages:2.0:Error"], status: "401", detail: "invalid token" },
    { status: 401 },
  );
}

async function resolveWorkspace(req: Request): Promise<string | null> {
  const rt = getRuntime();
  return authenticateScim(req.headers.get("authorization"), makeScimTokenResolver(rt.repo));
}

export async function GET(req: Request): Promise<Response> {
  const workspaceId = await resolveWorkspace(req);
  if (!workspaceId) return unauthorized();
  const rt = getRuntime();
  const users = await scimListUsers(workspaceId, { repo: rt.repo, clock: rt.clock, idGen: rt.idGen });
  return Response.json({
    schemas: ["urn:ietf:params:scim:api:messages:2.0:ListResponse"],
    totalResults: users.length,
    startIndex: 1,
    itemsPerPage: users.length,
    Resources: users.map(toScimUser),
  });
}

export async function POST(req: Request): Promise<Response> {
  const workspaceId = await resolveWorkspace(req);
  if (!workspaceId) return unauthorized();
  const rt = getRuntime();
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ status: "400", detail: "invalid JSON" }, { status: 400 });
  }
  const res = await scimCreateUser(workspaceId, body, { repo: rt.repo, clock: rt.clock, idGen: rt.idGen });
  if (!res.user) return Response.json({ status: String(res.status), detail: "bad request" }, { status: res.status });
  return Response.json(toScimUser(res.user), { status: res.status });
}
