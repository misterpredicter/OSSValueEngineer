/**
 * TOTP MFA (CA2) via `otplib`. The shared secret is generated here, encrypted at rest with the
 * per-workspace `LocalSecretCipher` (see `localIdentityProvider.ts`), and verified with an
 * injectable epoch so tests are deterministic (no ambient `Date.now()` in the check path).
 */

import { authenticator } from "otplib";

export interface TotpOptions {
  /** Verification instant in epoch ms. Injected for deterministic tests; the login route passes the request clock. */
  atMs?: number;
  /** Allowed ± time-steps of clock drift. Default 1 (±30s). */
  window?: number;
}

/** Generate a fresh base32 TOTP secret (to be encrypted before storage). */
export function generateTotpSecret(): string {
  return authenticator.generateSecret();
}

/** The otpauth:// URI a user scans into an authenticator app. */
export function totpUri(secret: string, account: string, issuer = "OpenValue"): string {
  return authenticator.keyuri(account, issuer, secret);
}

/** Generate the current 6-digit code for a secret at a given instant (used in tests + recovery UX). */
export function generateTotp(secret: string, atMs?: number): string {
  const prev = authenticator.options;
  try {
    if (atMs !== undefined) authenticator.options = { ...prev, epoch: atMs };
    return authenticator.generate(secret);
  } finally {
    authenticator.options = prev;
  }
}

/** Verify a submitted TOTP token against the secret. Deterministic when `atMs` is supplied. */
export function verifyTotp(secret: string, token: string, opts: TotpOptions = {}): boolean {
  const prev = authenticator.options;
  try {
    authenticator.options = {
      ...prev,
      window: opts.window ?? 1,
      ...(opts.atMs !== undefined ? { epoch: opts.atMs } : {}),
    };
    return authenticator.check(token.trim(), secret);
  } catch {
    return false;
  } finally {
    authenticator.options = prev;
  }
}
