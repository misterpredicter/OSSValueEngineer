/**
 * MFA recovery codes (CA2). A set of one-time codes shown ONCE at enrollment; only their hashes
 * are persisted (in `User.recoveryCodesHash` as a canonical JSON array of sha256 hex). Consuming
 * a code marks it used by removing its hash, so the caller persists the returned residual set.
 */

import { sha256Hex } from "./password";

const CODE_COUNT = 10;
const CODE_BYTES = 5; // 10 hex chars per code

export interface RecoveryCodeSet {
  /** Plaintext codes — surfaced to the user exactly once, never stored. */
  codes: string[];
  /** Canonical JSON array of sha256(code) hex digests — this is what persists. */
  hashBlob: string;
}

/** Generate `CODE_COUNT` recovery codes plus the storable hash blob. */
export function generateRecoveryCodes(random: (n: number) => Uint8Array): RecoveryCodeSet {
  const codes: string[] = [];
  for (let i = 0; i < CODE_COUNT; i++) {
    const bytes = random(CODE_BYTES);
    let hex = "";
    for (const b of bytes) hex += b.toString(16).padStart(2, "0");
    // Group as XXXXX-XXXXX for readability.
    codes.push(`${hex.slice(0, 5)}-${hex.slice(5, 10)}`);
  }
  return { codes, hashBlob: serialize(codes.map((c) => sha256Hex(normalize(c)))) };
}

function normalize(code: string): string {
  return code.replace(/-/g, "").trim().toLowerCase();
}

function serialize(hashes: string[]): string {
  return JSON.stringify(hashes);
}

function parse(blob: string | null | undefined): string[] {
  if (!blob) return [];
  try {
    const v = JSON.parse(blob);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

export interface RecoveryConsumeResult {
  ok: boolean;
  /** The new storable blob with the used code removed (unchanged on failure). */
  hashBlob: string;
}

/**
 * Attempt to consume one recovery code. On success returns a new hash blob with that code's hash
 * removed (one-time use); the caller persists it to `User.recoveryCodesHash`.
 */
export function consumeRecoveryCode(storedBlob: string | null | undefined, submitted: string): RecoveryConsumeResult {
  const hashes = parse(storedBlob);
  const target = sha256Hex(normalize(submitted));
  const idx = hashes.indexOf(target);
  if (idx === -1) return { ok: false, hashBlob: serialize(hashes) };
  hashes.splice(idx, 1);
  return { ok: true, hashBlob: serialize(hashes) };
}

/** How many recovery codes remain unused. */
export function remainingRecoveryCodes(storedBlob: string | null | undefined): number {
  return parse(storedBlob).length;
}
