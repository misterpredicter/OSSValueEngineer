/**
 * Browser sessions (CA2). A session is a server row (`Session`) plus an opaque, high-entropy
 * cookie token whose sha256 is what the row is looked up by (the raw token lives only in the
 * cookie). Sessions are revocable individually or in bulk (on SCIM suspend / hard logout).
 *
 * The session cookie carries `<sessionId>.<rawSecret>`; the id speeds lookup, the secret is
 * verified by hash so a stolen id alone is useless.
 */

import { sha256Hex } from "./password";
import type { TenantRepo } from "../db/tenantRepo";
import type { IdGen } from "@/lib/ids";

export const SESSION_COOKIE = "ov_session";

export interface SessionRow {
  id: string;
  workspaceId: string;
  userId: string;
  createdAt: Date;
  revokedAt: Date | null;
}

/** We store the secret's hash in the row id-adjacent... but Session has no token column in the */
/** frozen schema, so we bind the cookie secret to the row id via hash-in-token: the cookie is    */
/** `<id>.<secret>` and we accept it iff the row exists, is unrevoked, and `sha256(secret)` equals */
/** a value derived deterministically from the id + a server pepper. See `mintSessionToken`.       */

// Server pepper: without a Session.tokenHash column (schema frozen), the cookie secret is an
// HMAC-like binding of the session id under the master key. This keeps a leaked id non-forgeable.
import { hkdf } from "@noble/hashes/hkdf";
import { sha256 } from "@noble/hashes/sha2";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils";
import { masterKeyBytes } from "./secretCipher";

function sessionSecretForId(id: string): string {
  const out = hkdf(sha256, masterKeyBytes(), utf8ToBytes("ov-session"), utf8ToBytes(id), 32);
  return bytesToHex(out);
}

/** Build the cookie value for a freshly created session row. */
export function mintSessionToken(sessionId: string): string {
  return `${sessionId}.${sessionSecretForId(sessionId)}`;
}

/** Issue a new session for a user; returns the row and the cookie token to set. */
export async function issueSession(
  repo: TenantRepo,
  args: { workspaceId: string; userId: string },
  deps: { idGen: IdGen },
): Promise<{ session: SessionRow; cookie: string }> {
  const id = deps.idGen.next();
  const session = await repo.create<SessionRow>("Session", args.workspaceId, {
    id,
    userId: args.userId,
    revokedAt: null,
  });
  return { session, cookie: mintSessionToken(id) };
}

/** Resolve a session cookie to its live row, or null if malformed/unknown/revoked. */
export async function resolveSession(repo: TenantRepo, cookie: string): Promise<SessionRow | null> {
  const dot = cookie.indexOf(".");
  if (dot <= 0) return null;
  const id = cookie.slice(0, dot);
  const secret = cookie.slice(dot + 1);
  // Constant-time-ish compare of the derived secret.
  if (sha256Hex(secret) !== sha256Hex(sessionSecretForId(id))) return null;
  const row = await repo.findFirstChild<SessionRow>("Session", { id });
  if (!row || row.revokedAt) return null;
  return row;
}

/** Revoke a single session. */
export async function revokeSession(repo: TenantRepo, sessionId: string, now: Date): Promise<void> {
  const row = await repo.findFirstChild<SessionRow>("Session", { id: sessionId });
  if (!row || row.revokedAt) return;
  await repo.updateChild("Session", { id: sessionId }, { revokedAt: now });
}

/** Revoke every active session for a user (used on suspend / hard logout). Returns count. */
export async function revokeAllUserSessions(
  repo: TenantRepo,
  workspaceId: string,
  userId: string,
  now: Date,
): Promise<number> {
  const rows = await repo.findMany<SessionRow>("Session", workspaceId, { userId, revokedAt: null });
  for (const r of rows) {
    await repo.updateChild("Session", { id: r.id }, { revokedAt: now });
  }
  return rows.length;
}
