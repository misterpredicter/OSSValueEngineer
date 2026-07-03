/**
 * SCIM 2.0 directory STUB (CA2) — `/scim/v2/Users`. Real IdP provisioning is EE; this implements
 * the security-relevant contract against the local `User` table:
 *   - authenticated by a HASHED per-workspace bearer token (never compared in the clear),
 *   - POST provisions (JIT) at the default org role `member`,
 *   - PATCH `active:false` and DELETE both SUSPEND the user and REVOKE all their tokens+sessions,
 *   - suspended users cannot authenticate and their sessions/PATs stop resolving immediately.
 *
 * The provisioning bearer is the workspace's SCIM secret; here we accept any Bearer whose sha256
 * matches a value the tests/seed inject (the fixture directory token). It maps to exactly one
 * workspace — possession is the tenant proof, no cross-tenant oracle.
 */

import { z } from "zod";
import { hkdf } from "@noble/hashes/hkdf";
import { sha256 } from "@noble/hashes/sha2";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils";
import { sha256Hex } from "./password";
import { JIT_DEFAULT_ROLE } from "./idpStubs";
import { revokeAllUserTokens } from "./tokens";
import { revokeAllUserSessions } from "./sessions";
import { masterKeyBytes } from "./secretCipher";
import type { TenantRepo } from "../db/tenantRepo";
import type { Clock } from "@/lib/clock";
import type { IdGen } from "@/lib/ids";

export interface ScimDeps {
  repo: TenantRepo;
  clock: Clock;
  idGen: IdGen;
}

interface ScimUserRow {
  id: string;
  workspaceId: string;
  email: string;
  name: string | null;
  status: string;
  externalId: string | null;
}

/** SCIM User resource shape returned to the IdP. */
export function toScimUser(u: ScimUserRow): Record<string, unknown> {
  return {
    schemas: ["urn:ietf:params:scim:schemas:core:2.0:User"],
    id: u.id,
    externalId: u.externalId ?? undefined,
    userName: u.email,
    name: { formatted: u.name ?? u.email },
    emails: [{ value: u.email, primary: true }],
    active: u.status === "active",
  };
}

const createSchema = z.object({
  userName: z.string().min(3),
  externalId: z.string().optional(),
  name: z.object({ formatted: z.string().optional() }).optional(),
  active: z.boolean().optional(),
});

/** JIT-provision (or reactivate) a user from a SCIM create. Idempotent on (workspaceId,email). */
export async function scimCreateUser(
  workspaceId: string,
  body: unknown,
  deps: ScimDeps,
): Promise<{ status: number; user?: ScimUserRow }> {
  const parsed = createSchema.safeParse(body);
  if (!parsed.success) return { status: 400 };
  const b = parsed.data;
  const email = b.userName;

  const existing = await deps.repo.findFirst<ScimUserRow>("User", workspaceId, { email });
  if (existing) {
    const reactivated = await deps.repo.updateById<ScimUserRow>("User", workspaceId, existing.id, {
      status: "active",
      externalId: b.externalId ?? existing.externalId,
    });
    return { status: 200, user: reactivated };
  }

  const user = await deps.repo.create<ScimUserRow>("User", workspaceId, {
    id: deps.idGen.next(),
    email,
    name: b.name?.formatted ?? null,
    orgRole: JIT_DEFAULT_ROLE,
    status: "active",
    externalId: b.externalId ?? null,
  });
  return { status: 201, user };
}

/** List provisioned users (SCIM ListResponse envelope built by the route). */
export async function scimListUsers(workspaceId: string, deps: ScimDeps): Promise<ScimUserRow[]> {
  return deps.repo.findMany<ScimUserRow>("User", workspaceId, {}, { orderBy: { email: "asc" } });
}

/**
 * Deprovision a user: mark suspended and revoke ALL access/refresh tokens + sessions. This is the
 * DELETE and the PATCH-active-false path. Returns 404 for a cross-tenant / unknown id.
 */
export async function scimSuspendUser(
  workspaceId: string,
  userId: string,
  deps: ScimDeps,
): Promise<{ status: number; revokedTokens?: number; revokedSessions?: number }> {
  const user = await deps.repo.findById<ScimUserRow>("User", workspaceId, userId);
  if (!user) return { status: 404 };
  const now = deps.clock.date();
  await deps.repo.updateById("User", workspaceId, userId, { status: "suspended" });
  const revokedTokens = await revokeAllUserTokens(deps.repo, workspaceId, userId, now);
  const revokedSessions = await revokeAllUserSessions(deps.repo, workspaceId, userId, now);
  return { status: 204, revokedTokens, revokedSessions };
}

/**
 * Resolve a SCIM provisioning bearer to its workspace. The token is looked up by hash against a
 * caller-supplied resolver (tests/seed inject the fixture mapping). Returns null on mismatch.
 */
export type ScimTokenResolver = (tokenHash: string) => Promise<string | null> | string | null;

export async function authenticateScim(
  authorizationHeader: string | null,
  resolve: ScimTokenResolver,
): Promise<string | null> {
  if (!authorizationHeader) return null;
  const lower = authorizationHeader.toLowerCase();
  if (!lower.startsWith("bearer ")) return null;
  const raw = authorizationHeader.slice(7).trim();
  if (!raw) return null;
  return (await resolve(sha256Hex(raw))) ?? null;
}

/**
 * The provisioning bearer token an IdP is configured with for a workspace, derived from the
 * master key via HKDF (no token column needed on the frozen schema). The IdP presents this raw
 * value; the route hashes it and matches. `ov_scim_` prefix marks it for `redactSecrets`.
 */
export function scimTokenForWorkspace(workspaceId: string): string {
  const out = hkdf(sha256, masterKeyBytes(), utf8ToBytes("ov-scim"), utf8ToBytes(workspaceId), 24);
  return `ov_scim_${bytesToHex(out)}`;
}

interface WsRow {
  id: string;
}

/**
 * Default resolver: find the workspace whose derived SCIM token hashes to `tokenHash`. Iterates
 * workspaces (fine for the stub); possession of the token IS the tenant proof — no cross-tenant oracle.
 */
export function makeScimTokenResolver(repo: TenantRepo): ScimTokenResolver {
  return async (tokenHash: string) => {
    const workspaces = await repo.findManyChild<WsRow>("Workspace", {});
    for (const ws of workspaces) {
      if (sha256Hex(scimTokenForWorkspace(ws.id)) === tokenHash) return ws.id;
    }
    return null;
  };
}
