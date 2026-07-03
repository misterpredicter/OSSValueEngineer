/**
 * LocalIdentityProvider (CA2) — the real MVP authentication path: scrypt password + TOTP MFA
 * gate + one-time recovery codes, all against the local `User` table. On success it issues a
 * revocable `Session`. SSO (OIDC/SAML) is a validated stub (`idpStubs.ts`); SCIM provisions
 * users into the same table (`scim.ts`).
 *
 * MFA gate (blueprint acceptance): if a user has enrolled TOTP (`totpSeedCipher` present), a
 * password-only login is BLOCKED — a valid TOTP token or an unused recovery code is required.
 * A suspended user can never authenticate.
 *
 * SCHEMA NOTE: the frozen `User` model has no `passwordHash` column (see NEEDS-SCHEMA.md). Until
 * it lands, password material is read from `user.passwordHash` when present and this provider
 * degrades gracefully (a user with no stored hash cannot log in by password). TOTP/recovery use
 * the real `totpSeedCipher` / `recoveryCodesHash` columns and are fully persisted today.
 */

import { z } from "zod";
import { hashPassword, verifyPassword } from "./password";
import { generateTotpSecret, totpUri, verifyTotp } from "./totp";
import { consumeRecoveryCode, generateRecoveryCodes } from "./recoveryCodes";
import { localSecretCipher, type SealedSecret } from "./secretCipher";
import { issueSession, type SessionRow } from "./sessions";
import type { TenantRepo } from "../db/tenantRepo";
import type { Clock } from "@/lib/clock";
import type { IdGen } from "@/lib/ids";

export interface UserAuthRow {
  id: string;
  workspaceId: string;
  email: string;
  orgRole: string;
  status: string; // active|suspended
  totpSeedCipher: string | null;
  recoveryCodesHash: string | null;
  /** Proposed column (NEEDS-SCHEMA.md). Optional so the frozen schema still compiles/reads. */
  passwordHash?: string | null;
}

export interface LoginInput {
  workspaceId: string;
  email: string;
  password: string;
  /** 6-digit TOTP token; required when the user has enrolled MFA. */
  totp?: string;
  /** Recovery code, an alternative to `totp`. */
  recoveryCode?: string;
}

export type LoginOutcome =
  | { status: "ok"; user: UserAuthRow; session: SessionRow; cookie: string }
  | { status: "mfa_required" }
  | { status: "invalid_credentials" }
  | { status: "suspended" };

const loginSchema = z.object({
  workspaceId: z.string().min(1),
  email: z.string().min(3),
  password: z.string().min(1),
  totp: z.string().optional(),
  recoveryCode: z.string().optional(),
});

/** Encrypt a TOTP secret for storage (per-workspace envelope). */
export function sealTotpSecret(workspaceId: string, secret: string): string {
  return JSON.stringify(localSecretCipher.seal(workspaceId, secret));
}

/** Decrypt a stored TOTP secret for verification. */
export function openTotpSecret(workspaceId: string, cipher: string): string {
  const sealed = JSON.parse(cipher) as SealedSecret;
  return localSecretCipher.open(workspaceId, sealed);
}

export interface EnrollmentResult {
  totpSeedCipher: string;
  recoveryCodesHash: string;
  /** Shown to the user ONCE. */
  otpauthUri: string;
  recoveryCodes: string[];
  /** The raw secret, for a QR fallback; not persisted in the clear. */
  totpSecret: string;
}

/** Produce the fields to persist when a user enrolls MFA (does not write — caller persists). */
export function enrollMfa(
  workspaceId: string,
  account: string,
  random: (n: number) => Uint8Array,
): EnrollmentResult {
  const secret = generateTotpSecret();
  const recovery = generateRecoveryCodes(random);
  return {
    totpSeedCipher: sealTotpSecret(workspaceId, secret),
    recoveryCodesHash: recovery.hashBlob,
    otpauthUri: totpUri(secret, account),
    recoveryCodes: recovery.codes,
    totpSecret: secret,
  };
}

/** Hash a new password for storage (thin re-export so callers use one import surface). */
export function preparePassword(plaintext: string, random?: (n: number) => Uint8Array): string {
  return random ? hashPassword(plaintext, random) : hashPassword(plaintext);
}

/**
 * Authenticate a local user and, on full success (password + MFA when enrolled), issue a session.
 * Deterministic given the injected clock/idGen; MFA verification uses the injected clock instant.
 */
export async function authenticate(
  repo: TenantRepo,
  input: LoginInput,
  deps: { clock: Clock; idGen: IdGen },
): Promise<LoginOutcome> {
  const parsed = loginSchema.safeParse(input);
  if (!parsed.success) return { status: "invalid_credentials" };
  const a = parsed.data;

  const user = await repo.findFirst<UserAuthRow>("User", a.workspaceId, { email: a.email });
  if (!user) return { status: "invalid_credentials" };
  if (user.status === "suspended") return { status: "suspended" };

  // 1. Password factor.
  if (!user.passwordHash || !verifyPassword(a.password, user.passwordHash)) {
    return { status: "invalid_credentials" };
  }

  // 2. MFA gate — mandatory when a TOTP secret is enrolled.
  if (user.totpSeedCipher) {
    const okMfa = await verifySecondFactor(repo, user, a, deps.clock.now());
    if (!okMfa) {
      // No/invalid second factor supplied → blocked (never falls through to a session).
      return a.totp || a.recoveryCode ? { status: "invalid_credentials" } : { status: "mfa_required" };
    }
  }

  const { session, cookie } = await issueSession(repo, { workspaceId: user.workspaceId, userId: user.id }, deps);
  return { status: "ok", user, session, cookie };
}

async function verifySecondFactor(
  repo: TenantRepo,
  user: UserAuthRow,
  input: LoginInput,
  atMs: number,
): Promise<boolean> {
  if (input.totp && user.totpSeedCipher) {
    const secret = openTotpSecret(user.workspaceId, user.totpSeedCipher);
    if (verifyTotp(secret, input.totp, { atMs })) return true;
  }
  if (input.recoveryCode) {
    const res = consumeRecoveryCode(user.recoveryCodesHash, input.recoveryCode);
    if (res.ok) {
      // Burn the used recovery code (one-time).
      await repo.updateById("User", user.workspaceId, user.id, { recoveryCodesHash: res.hashBlob });
      return true;
    }
  }
  return false;
}
