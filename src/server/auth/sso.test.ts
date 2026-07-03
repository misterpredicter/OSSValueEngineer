/**
 * CA2 SSO stub suite: the OIDC + SAML providers run the full validation path (signature, state,
 * nonce/InResponseTo, replay-once) against locally signed fixtures. Pure — no DB, no network.
 */

import { describe, expect, it } from "vitest";
import { StubOidcProvider, StubSamlProvider, signFixture } from "./idpStubs";
import { fixedClock } from "@/lib/clock";
import { seededIdGen } from "@/lib/ids";

const KEY = "fixture-idp-key";

function deps(seed: string) {
  return { clock: fixedClock(), idGen: seededIdGen(seed) };
}

function oidcToken(payload: Record<string, unknown>): string {
  const json = JSON.stringify(payload);
  return `${json}.${signFixture(KEY, json)}`;
}

describe("StubOidcProvider", () => {
  it("accepts a correctly-signed token with matching state + nonce", () => {
    const p = new StubOidcProvider({ fixtureKey: KEY, authorizeUrl: "https://idp/authorize" }, deps("o1"));
    const begin = p.begin();
    const token = oidcToken({ sub: "abc", email: "u@ex.com", nonce: begin.nonce, jti: "j1" });
    const res = p.handleCallback({ state: begin.state, idToken: token });
    expect(res.ok).toBe(true);
    expect(res.claims).toEqual({ subject: "abc", email: "u@ex.com" });
  });

  it("rejects a bad signature", () => {
    const p = new StubOidcProvider({ fixtureKey: KEY, authorizeUrl: "https://idp/authorize" }, deps("o2"));
    const begin = p.begin();
    const json = JSON.stringify({ sub: "abc", email: "u@ex.com", nonce: begin.nonce, jti: "j1" });
    const res = p.handleCallback({ state: begin.state, idToken: `${json}.deadbeef` });
    expect(res).toMatchObject({ ok: false, reason: "bad_signature" });
  });

  it("rejects a nonce mismatch and an unknown state", () => {
    const p = new StubOidcProvider({ fixtureKey: KEY, authorizeUrl: "https://idp/authorize" }, deps("o3"));
    const begin = p.begin();
    const wrongNonce = p.handleCallback({ state: begin.state, idToken: oidcToken({ sub: "a", email: "e", nonce: "WRONG", jti: "j" }) });
    expect(wrongNonce).toMatchObject({ ok: false, reason: "nonce_mismatch" });

    const p2 = new StubOidcProvider({ fixtureKey: KEY, authorizeUrl: "https://idp/authorize" }, deps("o3b"));
    const begin2 = p2.begin();
    const unknown = p2.handleCallback({ state: "not-a-state", idToken: oidcToken({ sub: "a", email: "e", nonce: begin2.nonce, jti: "j" }) });
    expect(unknown).toMatchObject({ ok: false, reason: "unknown_or_expired_state" });
  });

  it("rejects replay of the same jti (state is single-use, so a fresh attempt is needed)", () => {
    const p = new StubOidcProvider({ fixtureKey: KEY, authorizeUrl: "https://idp/authorize" }, deps("o4"));
    const b1 = p.begin();
    const t1 = oidcToken({ sub: "a", email: "e", nonce: b1.nonce, jti: "shared" });
    expect(p.handleCallback({ state: b1.state, idToken: t1 }).ok).toBe(true);

    const b2 = p.begin();
    const t2 = oidcToken({ sub: "a", email: "e", nonce: b2.nonce, jti: "shared" });
    expect(p.handleCallback({ state: b2.state, idToken: t2 })).toMatchObject({ ok: false, reason: "replay_detected" });
  });
});

describe("StubSamlProvider", () => {
  function assertion(payload: Record<string, unknown>): string {
    const json = JSON.stringify(payload);
    return `${json}.${signFixture(KEY, json)}`;
  }

  it("accepts a signed assertion with a known InResponseTo, once", () => {
    const p = new StubSamlProvider({ fixtureKey: KEY, ssoUrl: "https://idp/saml" }, deps("s1"));
    const begin = p.begin();
    const a = assertion({ inResponseTo: begin.requestId, subject: "sub", email: "e@ex.com", assertionId: "aid1" });
    const res = p.handleResponse({ assertion: a });
    expect(res.ok).toBe(true);
    expect(res.claims?.email).toBe("e@ex.com");
  });

  it("rejects an unknown InResponseTo and a replayed assertion", () => {
    const p = new StubSamlProvider({ fixtureKey: KEY, ssoUrl: "https://idp/saml" }, deps("s2"));
    const unknown = p.handleResponse({ assertion: assertion({ inResponseTo: "nope", subject: "s", email: "e", assertionId: "x" }) });
    expect(unknown).toMatchObject({ ok: false, reason: "unknown_or_expired_request" });

    const b = p.begin();
    const a = assertion({ inResponseTo: b.requestId, subject: "s", email: "e", assertionId: "reused" });
    expect(p.handleResponse({ assertion: a }).ok).toBe(true);
    const b2 = p.begin();
    const a2 = assertion({ inResponseTo: b2.requestId, subject: "s", email: "e", assertionId: "reused" });
    expect(p.handleResponse({ assertion: a2 })).toMatchObject({ ok: false, reason: "replay_detected" });
  });
});
