/**
 * OAuth2 + PKCE authorization-code flow with rotating refresh tokens (CA9, scaffolded/secondary
 * path — PATs are the real MVP machine-auth). Endpoints are thin; this module holds the logic:
 *
 *   - `issueAuthCode` — persist an `OAuthAuthCode` bound to a PKCE `code_challenge`.
 *   - `exchangeCode` — verify the `code_verifier` against the challenge (S256 or plain), consume
 *     the code (one-time), and mint an `AccessToken` + a first `RefreshToken` in a new family.
 *   - `rotateRefresh` — the reuse-detection core: a refresh token is single-use. Presenting a
 *     token that was ALREADY used (rotated away) is treated as theft → the ENTIRE token family is
 *     revoked (all refresh tokens + their access tokens). A valid, unused token rotates to a fresh
 *     access+refresh pair (`rotatedFrom` links the chain) and marks the old one used.
 */

import { sha256 } from "@noble/hashes/sha2";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils";
import { sha256Hex } from "../auth/password";
import type { TenantRepo } from "../db/tenantRepo";
import type { Clock } from "@/lib/clock";
import type { IdGen } from "@/lib/ids";
import { ApiError, badRequest } from "../errors";

interface Deps {
  repo: TenantRepo;
  clock: Clock;
  idGen: IdGen;
}

const ACCESS_TTL_MS = 60 * 60 * 1000; // 1h
const REFRESH_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30d sliding
const REFRESH_HARD_TTL_MS = 90 * 24 * 60 * 60 * 1000; // 90d absolute
const CODE_TTL_MS = 5 * 60 * 1000;

function b64url(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("base64url");
}

/** PKCE verification: S256 compares base64url(sha256(verifier)); plain compares directly. */
export function verifyPkce(method: string, verifier: string, challenge: string): boolean {
  if (method === "S256") return b64url(sha256(utf8ToBytes(verifier))) === challenge;
  if (method === "plain") return verifier === challenge;
  return false;
}

interface OAuthClientRow {
  clientId: string;
  workspaceId: string;
  redirectUrisJson: unknown;
  grantTypesJson: unknown;
}

async function loadClient(repo: TenantRepo, clientId: string): Promise<OAuthClientRow | null> {
  return repo.findFirstChild<OAuthClientRow>("OAuthClient", { clientId });
}

function redirectUris(client: OAuthClientRow): string[] {
  const v = client.redirectUrisJson;
  return Array.isArray(v) ? (v as string[]) : [];
}

export interface IssueAuthCodeArgs {
  clientId: string;
  userId: string;
  scopes: string[];
  codeChallenge: string;
  codeChallengeMethod: string;
  redirectUri: string;
}

/** Persist an auth code for a resolved (client, user). Returns the opaque code string. */
export async function issueAuthCode(deps: Deps, args: IssueAuthCodeArgs): Promise<string> {
  const client = await loadClient(deps.repo, args.clientId);
  if (!client) throw badRequest("unknown client");
  if (!redirectUris(client).includes(args.redirectUri)) throw badRequest("redirect_uri mismatch");
  if (args.codeChallengeMethod !== "S256" && args.codeChallengeMethod !== "plain") {
    throw badRequest("unsupported code_challenge_method");
  }
  const code = "ov_ac_" + deps.idGen.next() + deps.idGen.next();
  await deps.repo.createChild("OAuthAuthCode", {
    code,
    clientId: args.clientId,
    workspaceId: client.workspaceId,
    userId: args.userId,
    scopes: args.scopes.join(" "),
    codeChallenge: args.codeChallenge,
    codeChallengeMethod: args.codeChallengeMethod,
    redirectUri: args.redirectUri,
    expiresAt: new Date(deps.clock.now() + CODE_TTL_MS),
    consumedAt: null,
  });
  return code;
}

export interface TokenResponse {
  access_token: string;
  refresh_token: string;
  token_type: "Bearer";
  expires_in: number;
  scope: string;
}

interface AuthCodeRow {
  code: string;
  clientId: string;
  workspaceId: string;
  userId: string;
  scopes: string;
  codeChallenge: string;
  codeChallengeMethod: string;
  redirectUri: string;
  expiresAt: Date;
  consumedAt: Date | null;
}

async function mintPair(
  deps: Deps,
  ctx: { workspaceId: string; userId: string; clientId: string; scopes: string; familyId: string; rotatedFrom?: string },
): Promise<TokenResponse> {
  const now = deps.clock.now();
  const rawAccess = "ov_oat_" + deps.idGen.next() + deps.idGen.next();
  const accessId = deps.idGen.next();
  await deps.repo.create("AccessToken", ctx.workspaceId, {
    id: accessId,
    tokenHash: sha256Hex(rawAccess),
    kind: "oauth",
    userId: ctx.userId,
    clientId: ctx.clientId,
    scopes: ctx.scopes,
    expiresAt: new Date(now + ACCESS_TTL_MS),
    revokedAt: null,
  });
  const rawRefresh = "ov_ort_" + deps.idGen.next() + deps.idGen.next();
  await deps.repo.create("RefreshToken", ctx.workspaceId, {
    id: deps.idGen.next(),
    tokenHash: sha256Hex(rawRefresh),
    accessTokenId: accessId,
    userId: ctx.userId,
    clientId: ctx.clientId,
    familyId: ctx.familyId,
    rotatedFrom: ctx.rotatedFrom ?? null,
    usedAt: null,
    expiresAt: new Date(now + REFRESH_TTL_MS),
    hardExpiresAt: new Date(now + REFRESH_HARD_TTL_MS),
    revokedAt: null,
  });
  return {
    access_token: rawAccess,
    refresh_token: rawRefresh,
    token_type: "Bearer",
    expires_in: Math.floor(ACCESS_TTL_MS / 1000),
    scope: ctx.scopes,
  };
}

/** authorization_code grant with PKCE. Consumes the code atomically-ish (marks consumed). */
export async function exchangeCode(
  deps: Deps,
  args: { code: string; codeVerifier: string; redirectUri: string; clientId: string },
): Promise<TokenResponse> {
  const row = await deps.repo.findFirstChild<AuthCodeRow>("OAuthAuthCode", { code: args.code });
  if (!row) throw badRequest("invalid code");
  if (row.consumedAt) throw badRequest("code already used");
  if (row.expiresAt.getTime() <= deps.clock.now()) throw badRequest("code expired");
  if (row.clientId !== args.clientId) throw badRequest("client mismatch");
  if (row.redirectUri !== args.redirectUri) throw badRequest("redirect_uri mismatch");
  if (!verifyPkce(row.codeChallengeMethod, args.codeVerifier, row.codeChallenge)) {
    throw badRequest("PKCE verification failed");
  }
  await deps.repo.updateChild("OAuthAuthCode", { code: row.code }, { consumedAt: deps.clock.date() });
  const familyId = deps.idGen.next();
  return mintPair(deps, {
    workspaceId: row.workspaceId,
    userId: row.userId,
    clientId: row.clientId,
    scopes: row.scopes,
    familyId,
  });
}

interface RefreshRow {
  id: string;
  tokenHash: string;
  accessTokenId: string;
  workspaceId: string;
  userId: string;
  clientId: string;
  familyId: string;
  usedAt: Date | null;
  expiresAt: Date;
  hardExpiresAt: Date;
  revokedAt: Date | null;
}

/** Revoke every refresh token in a family + their access tokens (reuse/theft response). */
export async function revokeFamily(deps: Deps, familyId: string): Promise<void> {
  const rows = await deps.repo.findManyChild<RefreshRow>("RefreshToken", { familyId });
  const now = deps.clock.date();
  for (const r of rows) {
    if (!r.revokedAt) await deps.repo.updateChild("RefreshToken", { id: r.id }, { revokedAt: now });
    await deps.repo.updateChild("AccessToken", { id: r.accessTokenId }, { revokedAt: now }).catch(() => undefined);
  }
}

/**
 * refresh_token grant with rotation + reuse detection. A reused (already-rotated) or revoked
 * token triggers a full family revoke and a hard error — the client must re-authenticate.
 */
export async function rotateRefresh(deps: Deps, args: { refreshToken: string; clientId: string }): Promise<TokenResponse> {
  const row = await deps.repo.findFirstChild<RefreshRow>("RefreshToken", { tokenHash: sha256Hex(args.refreshToken) });
  if (!row) throw badRequest("invalid refresh token");
  if (row.clientId !== args.clientId) throw badRequest("client mismatch");

  const now = deps.clock.now();

  // Reuse or revocation → theft response: nuke the whole family.
  if (row.usedAt || row.revokedAt) {
    await revokeFamily(deps, row.familyId);
    throw new ApiError(400, "invalid_grant", "refresh token reuse detected; token family revoked");
  }
  if (row.hardExpiresAt.getTime() <= now || row.expiresAt.getTime() <= now) {
    throw badRequest("refresh token expired");
  }

  // Rotate: mark this token used, revoke its paired access token, mint a fresh pair in the family.
  await deps.repo.updateChild("RefreshToken", { id: row.id }, { usedAt: deps.clock.date() });
  await deps.repo.updateChild("AccessToken", { id: row.accessTokenId }, { revokedAt: deps.clock.date() }).catch(() => undefined);

  // Preserve the previously granted scopes from the revoked access token if present.
  const prevAccess = await deps.repo.findFirstChild<{ scopes: string }>("AccessToken", { id: row.accessTokenId });
  return mintPair(deps, {
    workspaceId: row.workspaceId,
    userId: row.userId,
    clientId: row.clientId,
    scopes: prevAccess?.scopes ?? "",
    familyId: row.familyId,
    rotatedFrom: row.id,
  });
}
