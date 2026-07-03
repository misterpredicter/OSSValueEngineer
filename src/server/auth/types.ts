/**
 * Auth surface (originally seeded by CA3, now owned + hardened by CA2). The `AuthContext`
 * shape and the `can()` signature are the stable contract every service codes against and are
 * kept backward-compatible: the fields CA3 defined are unchanged; CA2 only ADDS optional
 * fields (`aclGrants`, `guest`) and replaces the `can()` body with the full resolver
 * (org-role base grants ∪ object `AclEntry` grants, permission ordering, guest-via-SharedLink).
 *
 * Nothing here reads globals: the AuthContext is built once at the request boundary (CA2
 * `buildAuthContext`, `src/server/auth/context.ts`) and passed explicitly into every service
 * call. Decisions derive ONLY from this server-built context — never from request bodies or
 * client-supplied headers (forged-header immunity).
 */

export type OrgRole = "owner" | "admin" | "manager" | "member" | "viewer";

export type Principal = {
  type: "user" | "service" | "agent";
  id: string;
  /** Set when a service/agent acts on behalf of a user (privilege inheritance). */
  onBehalfOf?: string;
};

export type Surface = "ui" | "rest" | "mcp" | "agent" | "sync" | "seed";

/** Permission verbs, ordered least→most privileged. */
export type Permission = "view" | "comment" | "edit" | "share" | "admin";

/**
 * A pre-resolved object-level grant attached to the context at build time. `context.ts`
 * unions the caller's `AclEntry` rows (over user + team + role principals) into this list so
 * `can()` stays a pure, synchronous function — no IO inside the authorization decision.
 */
export interface AclGrant {
  objectType: string;
  objectId: string;
  permission: Permission;
}

/**
 * The authorization + tenancy context for a single logical operation. `workspaceId` is the
 * tenant boundary; it is authoritative and set server-side — never read from request bodies.
 */
export interface AuthContext {
  workspaceId: string;
  principal: Principal;
  orgRole: OrgRole;
  teamIds: string[];
  scopes: string[];
  via: Surface;
  /** Pre-resolved object-level ACL grants (union over user/team/role principals). Optional. */
  aclGrants?: AclGrant[];
  /**
   * True for an external guest authenticated only by a `SharedLink` token. A guest gets NO
   * org-role base grant: it can act ONLY on the objects present in `aclGrants` (the shared
   * business case, at the link's permission level).
   */
  guest?: boolean;
}

export const PERMISSION_ORDER: Permission[] = ["view", "comment", "edit", "share", "admin"];

/** Highest permission each org role is granted by default (before object ACL grants). */
export const ROLE_BASE_PERMISSION: Record<OrgRole, Permission> = {
  owner: "admin",
  admin: "admin",
  manager: "share",
  member: "edit",
  viewer: "view",
};

/** Rank of a permission in the ordering (higher = more privileged). */
export function permissionRank(permission: Permission): number {
  return PERMISSION_ORDER.indexOf(permission);
}

export interface AuthzObject {
  type: string;
  id: string;
}

/**
 * `can()` — the single authorization decision. Resolves the caller's effective permission as
 * the MAX of:
 *   1. their org-role base grant (skipped entirely for guests), and
 *   2. any object-level `AclEntry` grant matching `object` (pre-resolved into `ctx.aclGrants`).
 * then compares it against the requested `permission` using the fixed ordering
 * `admin > share > edit > comment > view`.
 *
 * Determinism: pure function of the passed context; no IO, no globals. Guests with no matching
 * object grant (or any object-less check) resolve to `false` — deny-by-default.
 */
export function can(ctx: AuthContext, permission: Permission, object?: AuthzObject | null): boolean {
  const need = permissionRank(permission);

  // Role-base floor (guests have none — they are object-scoped only).
  let best = ctx.guest ? -1 : permissionRank(ROLE_BASE_PERMISSION[ctx.orgRole]);

  // Union object-level grants for THIS object.
  if (object && ctx.aclGrants) {
    for (const g of ctx.aclGrants) {
      if (g.objectType === object.type && g.objectId === object.id) {
        best = Math.max(best, permissionRank(g.permission));
      }
    }
  }

  return need <= best;
}

/** Convenience for building a system/seed context (full privileges within one workspace). */
export function systemContext(workspaceId: string, via: Surface = "seed"): AuthContext {
  return {
    workspaceId,
    principal: { type: "service", id: "system" },
    orgRole: "owner",
    teamIds: [],
    scopes: ["admin:*"],
    via,
  };
}
