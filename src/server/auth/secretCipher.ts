/**
 * LocalSecretCipher (CA2) — envelope encryption for integration secrets.
 *
 * Design (blueprint §B.8):
 *  - One master key from `OPENVALUE_MASTER_KEY` (a loud dev default when unset — never for prod).
 *  - A per-workspace Data Encryption Key (DEK) derived via HKDF-SHA256 with the workspaceId as
 *    info, so a leaked ciphertext from one tenant can't be decrypted with another tenant's DEK
 *    and the master key is never used directly as an AES key.
 *  - AES-256-GCM (node:crypto) with a random 12-byte IV per message; the GCM tag is stored
 *    separately. Ciphertext, IV, and tag are persisted (base64) on the `Secret` row.
 *  - `KmsSecretCipher` is a documented seam (not built): swap `deriveDek` for a KMS decrypt.
 *
 * There is NO plaintext read-back API on top of this at the service layer (see `secretService`);
 * decryption exists only for internal connector use.
 */

import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { hkdf } from "@noble/hashes/hkdf";
import { sha256 } from "@noble/hashes/sha2";
import { utf8ToBytes } from "@noble/hashes/utils";

const DEV_DEFAULT_KEY = "local-dev-master-key-change-me-0000000000000000";
export const LOCAL_KEY_ID = "local-hkdf-v1";

let warnedAboutDevKey = false;

/** Raw master key bytes from the environment, with a loud one-time warning on the dev default. */
export function masterKeyBytes(): Uint8Array {
  const raw = process.env.OPENVALUE_MASTER_KEY;
  if (!raw || raw === DEV_DEFAULT_KEY) {
    if (!warnedAboutDevKey) {
      warnedAboutDevKey = true;
      // eslint-disable-next-line no-console
      console.warn(
        "[secretCipher] OPENVALUE_MASTER_KEY is unset or the built-in dev default — " +
          "secrets are encrypted with a PUBLIC key. Set a real 32-byte key before any non-throwaway use.",
      );
    }
    return utf8ToBytes(DEV_DEFAULT_KEY);
  }
  return utf8ToBytes(raw);
}

/** Per-workspace DEK: HKDF(master, salt="ov-dek", info=workspaceId) → 32 bytes. */
function deriveDek(workspaceId: string): Buffer {
  const dek = hkdf(sha256, masterKeyBytes(), utf8ToBytes("ov-dek"), utf8ToBytes(workspaceId), 32);
  return Buffer.from(dek);
}

export interface SealedSecret {
  ciphertext: string; // base64
  iv: string; // base64
  tag: string; // base64
  keyId: string;
}

export interface SecretCipher {
  seal(workspaceId: string, plaintext: string): SealedSecret;
  open(workspaceId: string, sealed: SealedSecret): string;
}

export const localSecretCipher: SecretCipher = {
  seal(workspaceId, plaintext) {
    const dek = deriveDek(workspaceId);
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", dek, iv);
    const ct = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
    const tag = cipher.getAuthTag();
    return {
      ciphertext: ct.toString("base64"),
      iv: iv.toString("base64"),
      tag: tag.toString("base64"),
      keyId: LOCAL_KEY_ID,
    };
  },
  open(workspaceId, sealed) {
    const dek = deriveDek(workspaceId);
    const decipher = createDecipheriv("aes-256-gcm", dek, Buffer.from(sealed.iv, "base64"));
    decipher.setAuthTag(Buffer.from(sealed.tag, "base64"));
    const pt = Buffer.concat([
      decipher.update(Buffer.from(sealed.ciphertext, "base64")),
      decipher.final(),
    ]);
    return pt.toString("utf8");
  },
};

/**
 * Redact secret-shaped material before it reaches any log/error sink. Masks values of keys that
 * look sensitive and any inline token that matches known secret prefixes. Structural, cheap, and
 * safe to call on arbitrary objects/strings.
 */
const SENSITIVE_KEY = /(secret|password|token|apikey|api_key|authorization|ciphertext|private[_-]?key|dek)/i;
const SECRET_TOKEN = /\bov_pat_[A-Za-z0-9]+/g;

export function redactSecrets<T>(value: T): T {
  return redact(value, new Set()) as T;
}

function redact(value: unknown, seen: Set<object>): unknown {
  if (typeof value === "string") return value.replace(SECRET_TOKEN, "ov_pat_***");
  if (value === null || typeof value !== "object") return value;
  if (seen.has(value as object)) return "[circular]";
  seen.add(value as object);
  if (Array.isArray(value)) return value.map((v) => redact(v, seen));
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    out[k] = SENSITIVE_KEY.test(k) ? "***" : redact(v, seen);
  }
  return out;
}
