/**
 * Machine access tokens (CA2). OpenValue machine credentials are Personal Access Tokens with the
 * printable prefix `ov_pat_`; only the sha256 hash is stored (`AccessToken.tokenHash`), never the
 * raw token. Granular scopes are stored space-separated. Resolution is by hash lookup + expiry +
 * revocation checks. This is the real MVP machine-auth path (blueprint C11); the OAuth
 * access-token `kind` shares the same table and resolver.
 */

import { sha256Hex } from "./password";
import type { TenantRepo } from "../db/tenantRepo";
import type { Clock } from "@/lib/clock";
import type { IdGen } from "@/lib/ids";

export const PAT_PREFIX = "ov_pat_";

export interface MintedToken {
  /** The raw token — returned to the caller ONCE, never persisted. */
  token: string;
  tokenHash: string;
  id: string;
}

export interface AccessTokenRow {
  id: string;
  tokenHash: string;
  kind: string; // oauth|pat
  workspaceId: string;
  userId: string;
  clientId: string | null;
  scopes: string;
  expiresAt: Date;
  revokedAt: Date | null;
}

/** Deterministic-friendly raw-token body derived from the idGen (CSPRNG in prod, seeded in tests). */
function rawSecretFrom(idGen: IdGen): string {
  // Two id draws → ~48 hex chars of entropy under the seeded generator; CSPRNG under systemIdGen.
  return (idGen.next() + idGen.next()).replace(/[^a-z0-9]/gi, "").slice(0, 40);
}

/**
 * Create a PAT for a user with the given scopes. Persists only the hash. Returns the raw token
 * exactly once. `ttlMs` defaults to 365 days.
 */
export async function createPat(
  repo: TenantRepo,
  args: {
    workspaceId: string;
    userId: string;
    scopes: string[];
    ttlMs?: number;
  },
  deps: { clock: Clock; idGen: IdGen },
): Promise<MintedToken> {
  const token = PAT_PREFIX + rawSecretFrom(deps.idGen);
  const tokenHash = sha256Hex(token);
  const id = deps.idGen.next();
  const now = deps.clock.now();
  await repo.create("AccessToken", args.workspaceId, {
    id,
    tokenHash,
    kind: "pat",
    userId: args.userId,
    clientId: null,
    scopes: args.scopes.join(" "),
    expiresAt: new Date(now + (args.ttlMs ?? 365 * 24 * 60 * 60 * 1000)),
    revokedAt: null,
  });
  return { token, tokenHash, id };
}

/**
 * Resolve a raw bearer token (PAT or OAuth access token) to its live row, or null if unknown,
 * expired, or revoked. Hash lookup — the raw token is never compared in the clear against storage.
 *
 * NOTE: the token hash is globally unique, so this looks up across workspaces by hash; the
 * returned row's `workspaceId` becomes the authoritative tenant key. There is no cross-tenant
 * oracle here because possession of the token IS the workspace proof.
 */
export async function resolveBearer(
  repo: TenantRepo,
  rawToken: string,
  now: number,
): Promise<AccessTokenRow | null> {
  const tokenHash = sha256Hex(rawToken);
  const row = await repo.findFirstChild<AccessTokenRow>("AccessToken", { tokenHash });
  if (!row) return null;
  if (row.revokedAt) return null;
  if (row.expiresAt.getTime() <= now) return null;
  return row;
}

/** Revoke every access + refresh token for a user (used on SCIM suspend / hard logout). */
export async function revokeAllUserTokens(
  repo: TenantRepo,
  workspaceId: string,
  userId: string,
  now: Date,
): Promise<number> {
  const revokedAccess = await revokeManyByUser(repo, "AccessToken", { workspaceId, userId, revokedAt: null }, now);
  const revokedRefresh = await revokeManyByUser(repo, "RefreshToken", { workspaceId, userId, revokedAt: null }, now);
  return revokedAccess + revokedRefresh;
}

/** Set `revokedAt` on all matching child rows. Returns the count revoked. */
async function revokeManyByUser(
  repo: TenantRepo,
  model: "AccessToken" | "RefreshToken",
  where: Record<string, unknown>,
  now: Date,
): Promise<number> {
  const rows = await repo.findManyChild<{ id: string }>(model, where);
  for (const r of rows) {
    await repo.updateChild(model, { id: r.id }, { revokedAt: now });
  }
  return rows.length;
}
