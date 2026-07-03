/**
 * buildAuthContext (CA2) — the ONE place a request becomes an `AuthContext`. Every transport
 * (UI handlers, REST, MCP, agent) calls this at its boundary and then passes the returned
 * context explicitly into services. Nothing downstream re-derives identity.
 *
 * FORGED-HEADER IMMUNITY (blueprint acceptance): the tenant key, principal, org role, and scopes
 * come ONLY from the server-side session/token row that a credential resolves to. Client-supplied
 * `X-Workspace-Id`, `role`, `ownerId`, `isAdmin`, or body fields are NEVER consulted here. There
 * is intentionally no code path that reads identity from request headers other than the opaque
 * credential itself (session cookie / Bearer token).
 *
 * Credential precedence: `Authorization: Bearer <token>` (PAT/OAuth) → session cookie →
 * dev-autologin (only when `OPENVALUE_DEV_AUTOLOGIN=1`).
 */

import { resolveBearer } from "./tokens";
import { resolveSession } from "./sessions";
import { resolveAclGrants } from "./acl";
import { SESSION_COOKIE } from "./sessions";
import type { AuthContext, OrgRole, Surface } from "./types";
import type { TenantRepo } from "../db/tenantRepo";
import type { Clock } from "@/lib/clock";

const ORG_ROLES = new Set<OrgRole>(["owner", "admin", "manager", "member", "viewer"]);
function asOrgRole(v: string | null | undefined): OrgRole {
  return v && ORG_ROLES.has(v as OrgRole) ? (v as OrgRole) : "member";
}

interface UserRoleRow {
  id: string;
  orgRole: string;
  status: string;
}

interface TeamMembershipRow {
  teamId: string;
}

/** Parse a single cookie value out of a Cookie header. */
function readCookie(cookieHeader: string | null, name: string): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const eq = part.indexOf("=");
    if (eq === -1) continue;
    if (part.slice(0, eq).trim() === name) return decodeURIComponent(part.slice(eq + 1).trim());
  }
  return null;
}

export interface ContextDeps {
  repo: TenantRepo;
  clock: Clock;
}

/**
 * Resolve a Web `Request` to an authenticated `AuthContext`, or null if the caller is anonymous.
 * `via` records the transport surface for the audit trail.
 */
export async function buildAuthContext(
  req: Request,
  via: Surface,
  deps: ContextDeps,
): Promise<AuthContext | null> {
  const auth = req.headers.get("authorization");
  const bearer = auth?.toLowerCase().startsWith("bearer ") ? auth.slice(7).trim() : null;

  // 1. Bearer token (PAT / OAuth access token).
  if (bearer) {
    const tok = await resolveBearer(deps.repo, bearer, deps.clock.now());
    if (!tok) return null;
    return finishUserContext(deps.repo, tok.workspaceId, tok.userId, {
      via,
      scopes: tok.scopes ? tok.scopes.split(" ").filter(Boolean) : [],
      principalType: tok.kind === "pat" ? "service" : "user",
    });
  }

  // 2. Session cookie.
  const cookie = readCookie(req.headers.get("cookie"), SESSION_COOKIE);
  if (cookie) {
    const session = await resolveSession(deps.repo, cookie);
    if (!session) return null;
    return finishUserContext(deps.repo, session.workspaceId, session.userId, { via, scopes: [] });
  }

  // 3. Dev auto-login (opt-in, never in prod).
  if (process.env.OPENVALUE_DEV_AUTOLOGIN === "1") {
    const seed = await resolveDevAdmin(deps.repo);
    if (seed) {
      return finishUserContext(deps.repo, seed.workspaceId, seed.userId, { via, scopes: ["admin:*"] });
    }
  }

  return null;
}

/** Build the full context for a resolved (workspace,user), including team ids + ACL grants. */
async function finishUserContext(
  repo: TenantRepo,
  workspaceId: string,
  userId: string,
  opts: { via: Surface; scopes: string[]; principalType?: "user" | "service" | "agent" },
): Promise<AuthContext | null> {
  const user = await repo.findById<UserRoleRow>("User", workspaceId, userId);
  if (!user || user.status === "suspended") return null;
  const orgRole = asOrgRole(user.orgRole);
  const memberships = await repo.findManyChild<TeamMembershipRow>("TeamMembership", { userId });
  const teamIds = memberships.map((m) => m.teamId);
  const aclGrants = await resolveAclGrants(repo, workspaceId, { userId, teamIds, orgRole });
  return {
    workspaceId,
    principal: { type: opts.principalType ?? "user", id: userId },
    orgRole,
    teamIds,
    scopes: opts.scopes,
    via: opts.via,
    aclGrants,
  };
}

interface WorkspaceRow {
  id: string;
  createdAt: Date;
}

/** Deterministically pick the seed admin: earliest workspace, its earliest owner/admin user. */
async function resolveDevAdmin(repo: TenantRepo): Promise<{ workspaceId: string; userId: string } | null> {
  const ws = await repo.findFirstChild<WorkspaceRow>("Workspace", {}, { orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
  if (!ws) return null;
  const admin = await repo.findFirst<{ id: string }>(
    "User",
    ws.id,
    { orgRole: { in: ["owner", "admin"] }, status: "active" },
    { orderBy: [{ createdAt: "asc" }, { id: "asc" }] },
  );
  if (!admin) return null;
  return { workspaceId: ws.id, userId: admin.id };
}

/**
 * Build a guest `AuthContext` from a `SharedLink` token: no org-role base grant, only a single
 * object grant for the shared business case at the link's permission. Used by CA9's external
 * share endpoints. Returns null if the link is unknown, revoked, or expired.
 */
export async function buildGuestContext(
  repo: TenantRepo,
  token: string,
  nowMs: number,
): Promise<AuthContext | null> {
  const link = await repo.findFirstChild<{
    id: string;
    workspaceId: string;
    businessCaseId: string;
    scope: string;
    revokedAt: Date | null;
    expiresAt: Date | null;
  }>("SharedLink", { token });
  if (!link || link.revokedAt) return null;
  if (link.expiresAt && link.expiresAt.getTime() <= nowMs) return null;
  const permission = link.scope === "comment" ? "comment" : "view";
  return {
    workspaceId: link.workspaceId,
    principal: { type: "user", id: `guest:${link.id}` },
    orgRole: "viewer",
    teamIds: [],
    scopes: [],
    via: "rest",
    guest: true,
    aclGrants: [{ objectType: "BusinessCase", objectId: link.businessCaseId, permission }],
  };
}
