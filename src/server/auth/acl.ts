/**
 * Object-level ACL resolution (CA2). `AclEntry` rows are deny-by-default, object-scoped grants
 * that ELEVATE a principal's permission above their org-role base for a specific object. A grant
 * can name a `user`, a `team`, or an org `role` principal; the caller's effective grants are the
 * union over their user id + team ids + org role.
 *
 * The resolver runs once at the request boundary (`context.ts`) and its result is attached to the
 * `AuthContext` as `aclGrants`, so `can()` stays pure + synchronous (no IO in the authz decision).
 */

import type { TenantRepo } from "../db/tenantRepo";
import type { AclGrant, OrgRole, Permission } from "./types";

interface AclEntryRow {
  objectType: string;
  objectId: string;
  principalType: string; // user|team|role
  principalId: string;
  permission: string; // view|comment|edit|share|admin
}

const PERMISSIONS = new Set<Permission>(["view", "comment", "edit", "share", "admin"]);

function asPermission(v: string): Permission | null {
  return PERMISSIONS.has(v as Permission) ? (v as Permission) : null;
}

export interface Principalish {
  userId: string;
  teamIds: string[];
  orgRole: OrgRole;
}

/**
 * Resolve every object-level grant that applies to `who` within one workspace. Reads through
 * the tenant repo (workspace-scoped), so a cross-tenant AclEntry can never be returned.
 */
export async function resolveAclGrants(
  repo: TenantRepo,
  workspaceId: string,
  who: Principalish,
): Promise<AclGrant[]> {
  const rows = await repo.findMany<AclEntryRow>("AclEntry", workspaceId, {});
  const teamSet = new Set(who.teamIds);
  const grants: AclGrant[] = [];
  for (const r of rows) {
    const matches =
      (r.principalType === "user" && r.principalId === who.userId) ||
      (r.principalType === "team" && teamSet.has(r.principalId)) ||
      (r.principalType === "role" && r.principalId === who.orgRole);
    if (!matches) continue;
    const perm = asPermission(r.permission);
    if (!perm) continue;
    grants.push({ objectType: r.objectType, objectId: r.objectId, permission: perm });
  }
  return grants;
}

/**
 * Grant an object-level permission to a principal (idempotent on the composite unique). Used
 * when a creator should get `admin` on a new object, or a team `view`. Deny-by-default means the
 * absence of a row is a non-grant; this only ADDS.
 */
export async function grantAcl(
  repo: TenantRepo,
  workspaceId: string,
  idGen: { next(): string },
  grant: {
    objectType: string;
    objectId: string;
    principalType: "user" | "team" | "role";
    principalId: string;
    permission: Permission;
  },
): Promise<void> {
  const existing = await repo.findFirst<{ id: string }>("AclEntry", workspaceId, {
    objectType: grant.objectType,
    objectId: grant.objectId,
    principalType: grant.principalType,
    principalId: grant.principalId,
    permission: grant.permission,
  });
  if (existing) return;
  await repo.create("AclEntry", workspaceId, {
    id: idGen.next(),
    objectType: grant.objectType,
    objectId: grant.objectId,
    principalType: grant.principalType,
    principalId: grant.principalId,
    permission: grant.permission,
  });
}
