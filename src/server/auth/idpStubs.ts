/**
 * SSO stubs (CA2) — OIDC + SAML. These are STUBS in that they talk to no real IdP; but they run
 * the FULL security-relevant validation path against locally signed fixtures:
 *   - a per-attempt `state` (CSRF) and `nonce` (replay) are minted and must round-trip,
 *   - the assertion/id-token is HMAC-signed with a fixture key and the signature is verified,
 *   - a replay cache rejects a second use of the same assertion id / nonce,
 *   - successful login JIT-provisions the user at the default org role (`member`).
 * Real OIDC discovery / SAML metadata / X.509 signature validation is EE (docs/sso-real.md).
 *
 * The point is that the wiring around SSO (nonce/state/replay/JIT) is correct and tested, so
 * swapping the fixture verifier for a real one is the only remaining step.
 */

import { hmac } from "@noble/hashes/hmac";
import { sha256 } from "@noble/hashes/sha2";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils";
import type { IdGen } from "@/lib/ids";
import type { Clock } from "@/lib/clock";

/** Sign a fixture assertion payload the way a local "IdP" would. Exported for test fixtures. */
export function signFixture(key: string, payloadJson: string): string {
  return bytesToHex(hmac(sha256, utf8ToBytes(key), utf8ToBytes(payloadJson)));
}

function verifyFixture(key: string, payloadJson: string, sig: string): boolean {
  const expected = signFixture(key, payloadJson);
  // length-checked constant-time compare
  if (expected.length !== sig.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ sig.charCodeAt(i);
  return diff === 0;
}

interface PendingAuth {
  state: string;
  nonce: string;
  createdAtMs: number;
}

export interface SsoResult {
  ok: boolean;
  reason?: string;
  claims?: { subject: string; email: string };
}

/** In-memory replay cache + pending-state store. One per provider instance (per workspace). */
class ReplayGuard {
  private readonly pending = new Map<string, PendingAuth>();
  private readonly consumed = new Set<string>();
  constructor(private readonly ttlMs = 10 * 60 * 1000) {}

  remember(p: PendingAuth): void {
    this.pending.set(p.state, p);
  }
  takePending(state: string, nowMs: number): PendingAuth | null {
    const p = this.pending.get(state);
    if (!p) return null;
    this.pending.delete(state);
    if (nowMs - p.createdAtMs > this.ttlMs) return null;
    return p;
  }
  consumeOnce(id: string): boolean {
    if (this.consumed.has(id)) return false;
    this.consumed.add(id);
    return true;
  }
}

export interface OidcConfig {
  fixtureKey: string; // shared secret standing in for the IdP signing key
  authorizeUrl: string;
}

export class StubOidcProvider {
  private readonly guard = new ReplayGuard();
  constructor(private readonly cfg: OidcConfig, private readonly deps: { idGen: IdGen; clock: Clock }) {}

  /** Begin an auth attempt: mint state+nonce, return the redirect URL the browser would follow. */
  begin(): { redirectUrl: string; state: string; nonce: string } {
    const state = this.deps.idGen.next();
    const nonce = this.deps.idGen.next();
    this.guard.remember({ state, nonce, createdAtMs: this.deps.clock.now() });
    const url = `${this.cfg.authorizeUrl}?response_type=code&state=${state}&nonce=${nonce}`;
    return { redirectUrl: url, state, nonce };
  }

  /**
   * Handle the IdP callback. `idToken` is a fixture of the form `<payloadJson>.<sig>` where
   * payload = { iss, sub, email, nonce, jti }. Validates signature, state, nonce, and replay.
   */
  handleCallback(args: { state: string; idToken: string }): SsoResult {
    const now = this.deps.clock.now();
    const pending = this.guard.takePending(args.state, now);
    if (!pending) return { ok: false, reason: "unknown_or_expired_state" };

    const dot = args.idToken.lastIndexOf(".");
    if (dot <= 0) return { ok: false, reason: "malformed_token" };
    const payloadJson = args.idToken.slice(0, dot);
    const sig = args.idToken.slice(dot + 1);
    if (!verifyFixture(this.cfg.fixtureKey, payloadJson, sig)) return { ok: false, reason: "bad_signature" };

    let payload: { sub?: string; email?: string; nonce?: string; jti?: string };
    try {
      payload = JSON.parse(payloadJson);
    } catch {
      return { ok: false, reason: "malformed_payload" };
    }
    if (payload.nonce !== pending.nonce) return { ok: false, reason: "nonce_mismatch" };
    if (!payload.jti || !this.guard.consumeOnce(payload.jti)) return { ok: false, reason: "replay_detected" };
    if (!payload.sub || !payload.email) return { ok: false, reason: "missing_claims" };
    return { ok: true, claims: { subject: payload.sub, email: payload.email } };
  }
}

export interface SamlConfig {
  fixtureKey: string;
  ssoUrl: string;
}

export class StubSamlProvider {
  private readonly guard = new ReplayGuard();
  constructor(private readonly cfg: SamlConfig, private readonly deps: { idGen: IdGen; clock: Clock }) {}

  begin(): { redirectUrl: string; requestId: string } {
    const requestId = this.deps.idGen.next();
    this.guard.remember({ state: requestId, nonce: requestId, createdAtMs: this.deps.clock.now() });
    return { redirectUrl: `${this.cfg.ssoUrl}?SAMLRequest=${requestId}`, requestId };
  }

  /** `assertion` = `<payloadJson>.<sig>`, payload = { inResponseTo, subject, email, assertionId }. */
  handleResponse(args: { assertion: string }): SsoResult {
    const now = this.deps.clock.now();
    const dot = args.assertion.lastIndexOf(".");
    if (dot <= 0) return { ok: false, reason: "malformed_assertion" };
    const payloadJson = args.assertion.slice(0, dot);
    const sig = args.assertion.slice(dot + 1);
    if (!verifyFixture(this.cfg.fixtureKey, payloadJson, sig)) return { ok: false, reason: "bad_signature" };

    let payload: { inResponseTo?: string; subject?: string; email?: string; assertionId?: string };
    try {
      payload = JSON.parse(payloadJson);
    } catch {
      return { ok: false, reason: "malformed_payload" };
    }
    const pending = payload.inResponseTo ? this.guard.takePending(payload.inResponseTo, now) : null;
    if (!pending) return { ok: false, reason: "unknown_or_expired_request" };
    if (!payload.assertionId || !this.guard.consumeOnce(payload.assertionId)) {
      return { ok: false, reason: "replay_detected" };
    }
    if (!payload.subject || !payload.email) return { ok: false, reason: "missing_claims" };
    return { ok: true, claims: { subject: payload.subject, email: payload.email } };
  }
}

/** Default org role for a JIT-provisioned SSO/SCIM user. */
export const JIT_DEFAULT_ROLE = "member";
