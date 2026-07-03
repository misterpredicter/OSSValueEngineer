/**
 * CA2 crypto suite: scrypt password hashing, TOTP verification (deterministic epoch), recovery
 * codes (one-time), the LocalSecretCipher envelope, and the redactSecrets log helper. Pure — no DB.
 */

import { describe, expect, it } from "vitest";
import { hashPassword, verifyPassword, sha256Hex } from "./password";
import { generateTotp, generateTotpSecret, verifyTotp } from "./totp";
import { consumeRecoveryCode, generateRecoveryCodes, remainingRecoveryCodes } from "./recoveryCodes";
import { localSecretCipher, redactSecrets, LOCAL_KEY_ID } from "./secretCipher";

/** Deterministic byte source for reproducible salts/codes. */
function seqRandom(start = 1): (n: number) => Uint8Array {
  let c = start;
  return (n) => Uint8Array.from({ length: n }, () => (c = (c + 7) & 0xff));
}

describe("password hashing (scrypt)", () => {
  it("verifies the correct password and rejects a wrong one", () => {
    const stored = hashPassword("correct horse battery staple", seqRandom());
    expect(stored.startsWith("scrypt$")).toBe(true);
    expect(verifyPassword("correct horse battery staple", stored)).toBe(true);
    expect(verifyPassword("wrong", stored)).toBe(false);
  });

  it("produces different hashes for different salts and is malformed-safe", () => {
    const a = hashPassword("pw", seqRandom(1));
    const b = hashPassword("pw", seqRandom(99));
    expect(a).not.toBe(b);
    expect(verifyPassword("pw", "not-a-hash")).toBe(false);
    expect(verifyPassword("pw", "scrypt$15$8$1$zz$zz")).toBe(false);
  });

  it("sha256Hex is stable", () => {
    expect(sha256Hex("ov_pat_abc")).toBe(sha256Hex("ov_pat_abc"));
    expect(sha256Hex("a")).not.toBe(sha256Hex("b"));
  });
});

describe("TOTP MFA", () => {
  it("accepts a code generated at the same instant and rejects a bad code", () => {
    const secret = generateTotpSecret();
    const at = Date.UTC(2026, 0, 1, 12, 0, 0);
    const token = generateTotp(secret, at);
    expect(verifyTotp(secret, token, { atMs: at })).toBe(true);
    expect(verifyTotp(secret, "000000", { atMs: at })).toBe(false);
  });

  it("rejects a code far outside the drift window", () => {
    const secret = generateTotpSecret();
    const at = Date.UTC(2026, 0, 1, 12, 0, 0);
    const token = generateTotp(secret, at);
    // 10 minutes later is well beyond ±1 step.
    expect(verifyTotp(secret, token, { atMs: at + 10 * 60 * 1000 })).toBe(false);
  });
});

describe("recovery codes", () => {
  it("generates hashed codes and consumes each exactly once", () => {
    const { codes, hashBlob } = generateRecoveryCodes(seqRandom());
    expect(codes).toHaveLength(10);
    expect(remainingRecoveryCodes(hashBlob)).toBe(10);

    const first = consumeRecoveryCode(hashBlob, codes[0]!);
    expect(first.ok).toBe(true);
    expect(remainingRecoveryCodes(first.hashBlob)).toBe(9);

    // Reusing the same code fails against the residual blob.
    const reuse = consumeRecoveryCode(first.hashBlob, codes[0]!);
    expect(reuse.ok).toBe(false);

    // An unknown code fails.
    expect(consumeRecoveryCode(hashBlob, "zzzzz-zzzzz").ok).toBe(false);
  });
});

describe("LocalSecretCipher", () => {
  it("round-trips per workspace and rejects a foreign workspace DEK", () => {
    const sealed = localSecretCipher.seal("wsA", "super-secret-token");
    expect(sealed.keyId).toBe(LOCAL_KEY_ID);
    expect(sealed.ciphertext).not.toContain("super-secret");
    expect(localSecretCipher.open("wsA", sealed)).toBe("super-secret-token");
    // A different workspace derives a different DEK → GCM auth fails.
    expect(() => localSecretCipher.open("wsB", sealed)).toThrow();
  });

  it("detects tampering via the GCM tag", () => {
    const sealed = localSecretCipher.seal("wsA", "x");
    const tampered = { ...sealed, ciphertext: Buffer.from("00", "hex").toString("base64") };
    expect(() => localSecretCipher.open("wsA", tampered)).toThrow();
  });
});

describe("redactSecrets", () => {
  it("masks sensitive keys and inline PAT tokens", () => {
    const out = redactSecrets({
      apiKey: "sk-123",
      password: "hunter2",
      nested: { authorization: "Bearer x", note: "call ov_pat_abcdef123 now" },
      safe: 42,
    });
    expect(out.apiKey).toBe("***");
    expect(out.password).toBe("***");
    expect(out.nested.authorization).toBe("***");
    expect(out.nested.note).toBe("call ov_pat_*** now");
    expect(out.safe).toBe(42);
  });
});
