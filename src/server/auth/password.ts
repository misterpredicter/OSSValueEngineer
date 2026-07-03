/**
 * Password hashing (CA2) — scrypt via `@noble/hashes` (pure JS, portable, no native addon).
 *
 * Stored form is a self-describing string:
 *   `scrypt$<logN>$<r>$<p>$<saltHex>$<hashHex>`
 * so parameters travel with the hash and can be tuned later without a migration. Verification
 * is constant-time on the digest bytes. No plaintext is ever persisted or logged.
 */

import { scrypt } from "@noble/hashes/scrypt";
import { sha256 } from "@noble/hashes/sha2";
import { bytesToHex, hexToBytes, utf8ToBytes } from "@noble/hashes/utils";

// Interactive-login cost. logN=15 → N=32768; modest but real. Tunable via the stored string.
const LOG_N = 15;
const R = 8;
const P = 1;
const DK_LEN = 32;
const SALT_LEN = 16;

export interface RandomBytes {
  (n: number): Uint8Array;
}

/** Default CSPRNG salt source. Deterministic seeds inject their own for reproducible fixtures. */
const defaultRandom: RandomBytes = (n) => {
  const b = new Uint8Array(n);
  globalThis.crypto.getRandomValues(b);
  return b;
};

function derive(password: string, salt: Uint8Array, logN: number, r: number, p: number): Uint8Array {
  return scrypt(utf8ToBytes(password.normalize("NFKC")), salt, { N: 2 ** logN, r, p, dkLen: DK_LEN });
}

/** Hash a password into the self-describing stored form. */
export function hashPassword(password: string, random: RandomBytes = defaultRandom): string {
  if (password.length === 0) throw new Error("password must not be empty");
  const salt = random(SALT_LEN);
  const hash = derive(password, salt, LOG_N, R, P);
  return `scrypt$${LOG_N}$${R}$${P}$${bytesToHex(salt)}$${bytesToHex(hash)}`;
}

/** Constant-time byte comparison. */
function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  return diff === 0;
}

/** Verify a password against a stored hash. Returns false on any malformed/mismatched input. */
export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;
  const logN = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  const saltHex = parts[4] ?? "";
  const hashHex = parts[5] ?? "";
  if (!Number.isInteger(logN) || !Number.isInteger(r) || !Number.isInteger(p)) return false;
  let salt: Uint8Array;
  let expected: Uint8Array;
  try {
    salt = hexToBytes(saltHex);
    expected = hexToBytes(hashHex);
  } catch {
    return false;
  }
  const actual = derive(password, salt, logN, r, p);
  return timingSafeEqual(actual, expected);
}

/** SHA-256 hex of a token (PATs, session tokens, tenant SCIM bearers) — never store the raw token. */
export function sha256Hex(value: string): string {
  return bytesToHex(sha256(utf8ToBytes(value)));
}
