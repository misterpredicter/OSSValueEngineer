/**
 * CA2 identity flows (T12–T18 + MFA gate): password + MFA login, session issue/resolve/revoke,
 * PAT mint/resolve/expiry/revoke, and SCIM JIT-provision + suspend-revokes-everything. Uses the
 * in-memory FakeRepo so the flows are exercised end-to-end without the frozen schema's missing
 * `passwordHash` column (NEEDS-SCHEMA.md) — the crypto itself is real.
 */

import { describe, expect, it } from "vitest";
import { fakeRepo } from "./fixtures/ca2FakeRepo";
import { fixedClock } from "@/lib/clock";
import { seededIdGen } from "@/lib/ids";
import { authenticate, enrollMfa, preparePassword } from "@/server/auth/localIdentityProvider";
import { resolveSession, revokeAllUserSessions } from "@/server/auth/sessions";
import { createPat, resolveBearer, revokeAllUserTokens } from "@/server/auth/tokens";
import { scimCreateUser, scimSuspendUser } from "@/server/auth/scim";

const WS = "ws-identity";
const AT = Date.UTC(2026, 0, 1, 12, 0, 0);

function det(seed: string) {
  return { clock: fixedClock(AT), idGen: seededIdGen(seed) };
}

function seqRandom(start = 3): (n: number) => Uint8Array {
  let c = start;
  return (n) => Uint8Array.from({ length: n }, () => (c = (c + 13) & 0xff));
}

function makeUser(over: Record<string, unknown> = {}) {
  return {
    id: "u1",
    workspaceId: WS,
    email: "rep@northwind.example",
    orgRole: "member",
    status: "active",
    totpSeedCipher: null,
    recoveryCodesHash: null,
    passwordHash: preparePassword("hunter2", seqRandom()),
    ...over,
  };
}

describe("password login + MFA gate", () => {
  it("logs in with a correct password when no MFA is enrolled", async () => {
    const repo = fakeRepo();
    repo.seed("User", [makeUser()]);
    const out = await authenticate(repo, { workspaceId: WS, email: "rep@northwind.example", password: "hunter2" }, det("s1"));
    expect(out.status).toBe("ok");
    if (out.status !== "ok") return;
    // The issued session resolves.
    const session = await resolveSession(repo, out.cookie);
    expect(session?.userId).toBe("u1");
  });

  it("rejects a wrong password", async () => {
    const repo = fakeRepo();
    repo.seed("User", [makeUser()]);
    const out = await authenticate(repo, { workspaceId: WS, email: "rep@northwind.example", password: "nope" }, det("s2"));
    expect(out.status).toBe("invalid_credentials");
  });

  it("BLOCKS a password-only login when TOTP is enrolled (MFA gate)", async () => {
    const enrollment = enrollMfa(WS, "rep@northwind.example", seqRandom());
    const repo = fakeRepo();
    repo.seed("User", [makeUser({ totpSeedCipher: enrollment.totpSeedCipher, recoveryCodesHash: enrollment.recoveryCodesHash })]);
    const out = await authenticate(repo, { workspaceId: WS, email: "rep@northwind.example", password: "hunter2" }, det("s3"));
    expect(out.status).toBe("mfa_required");
  });

  it("accepts a valid TOTP token to pass the gate", async () => {
    const enrollment = enrollMfa(WS, "rep@northwind.example", seqRandom());
    const { generateTotp } = await import("@/server/auth/totp");
    const token = generateTotp(enrollment.totpSecret, AT);
    const repo = fakeRepo();
    repo.seed("User", [makeUser({ totpSeedCipher: enrollment.totpSeedCipher, recoveryCodesHash: enrollment.recoveryCodesHash })]);
    const out = await authenticate(
      repo,
      { workspaceId: WS, email: "rep@northwind.example", password: "hunter2", totp: token },
      det("s4"),
    );
    expect(out.status).toBe("ok");
  });

  it("rejects an invalid TOTP token", async () => {
    const enrollment = enrollMfa(WS, "rep@northwind.example", seqRandom());
    const repo = fakeRepo();
    repo.seed("User", [makeUser({ totpSeedCipher: enrollment.totpSeedCipher, recoveryCodesHash: enrollment.recoveryCodesHash })]);
    const out = await authenticate(
      repo,
      { workspaceId: WS, email: "rep@northwind.example", password: "hunter2", totp: "000000" },
      det("s5"),
    );
    expect(out.status).toBe("invalid_credentials");
  });

  it("accepts a recovery code once, then burns it", async () => {
    const enrollment = enrollMfa(WS, "rep@northwind.example", seqRandom());
    const repo = fakeRepo();
    repo.seed("User", [makeUser({ totpSeedCipher: enrollment.totpSeedCipher, recoveryCodesHash: enrollment.recoveryCodesHash })]);
    const code = enrollment.recoveryCodes[0]!;

    const first = await authenticate(
      repo,
      { workspaceId: WS, email: "rep@northwind.example", password: "hunter2", recoveryCode: code },
      det("s6"),
    );
    expect(first.status).toBe("ok");

    const reuse = await authenticate(
      repo,
      { workspaceId: WS, email: "rep@northwind.example", password: "hunter2", recoveryCode: code },
      det("s6b"),
    );
    expect(reuse.status).toBe("invalid_credentials");
  });

  it("never authenticates a suspended user", async () => {
    const repo = fakeRepo();
    repo.seed("User", [makeUser({ status: "suspended" })]);
    const out = await authenticate(repo, { workspaceId: WS, email: "rep@northwind.example", password: "hunter2" }, det("s7"));
    expect(out.status).toBe("suspended");
  });
});

describe("machine PATs", () => {
  it("mints an ov_pat_ token, resolves it, and stops after revoke/expiry", async () => {
    const repo = fakeRepo();
    const minted = await createPat(repo, { workspaceId: WS, userId: "u1", scopes: ["cases:read"], ttlMs: 60_000 }, det("p1"));
    expect(minted.token.startsWith("ov_pat_")).toBe(true);

    const resolved = await resolveBearer(repo, minted.token, AT);
    expect(resolved?.userId).toBe("u1");
    expect(resolved?.scopes).toBe("cases:read");

    // Expired.
    expect(await resolveBearer(repo, minted.token, AT + 120_000)).toBeNull();

    // Revoked.
    await revokeAllUserTokens(repo, WS, "u1", new Date(AT));
    expect(await resolveBearer(repo, minted.token, AT)).toBeNull();
  });
});

describe("SCIM provisioning (T14–T18)", () => {
  it("JIT-provisions at the default member role and is idempotent", async () => {
    const repo = fakeRepo();
    const first = await scimCreateUser(WS, { userName: "new@northwind.example", externalId: "ext-1" }, { repo, ...det("c1") });
    expect(first.status).toBe(201);
    expect(repo.all("User").find((u) => u.email === "new@northwind.example")?.orgRole).toBe("member");

    const again = await scimCreateUser(WS, { userName: "new@northwind.example" }, { repo, ...det("c2") });
    expect(again.status).toBe(200); // reactivate/no-dup
    expect(repo.all("User").filter((u) => u.email === "new@northwind.example")).toHaveLength(1);
  });

  it("suspend revokes ALL tokens + sessions and blocks subsequent auth", async () => {
    const repo = fakeRepo();
    // Provision, mint a PAT + a session, then suspend.
    const created = await scimCreateUser(WS, { userName: "victim@northwind.example" }, { repo, ...det("d1") });
    const userId = created.user!.id;
    await repo.updateById("User", WS, userId, { passwordHash: preparePassword("pw", seqRandom()) });

    const minted = await createPat(repo, { workspaceId: WS, userId, scopes: ["cases:read"] }, det("d2"));
    await repo.create("Session", WS, { id: "sess1", userId, revokedAt: null });
    await repo.create("RefreshToken", WS, { id: "rt1", userId, revokedAt: null });

    expect(await resolveBearer(repo, minted.token, AT)).not.toBeNull();

    const res = await scimSuspendUser(WS, userId, { repo, ...det("d3") });
    expect(res.status).toBe(204);
    expect((res.revokedTokens ?? 0) >= 2).toBe(true); // access + refresh
    expect(res.revokedSessions).toBe(1);

    // Token no longer resolves; user is suspended.
    expect(await resolveBearer(repo, minted.token, AT)).toBeNull();
    const relogin = await authenticate(repo, { workspaceId: WS, email: "victim@northwind.example", password: "pw" }, det("d4"));
    expect(relogin.status).toBe("suspended");
  });

  it("returns 404 for an unknown/cross-tenant user id on suspend", async () => {
    const repo = fakeRepo();
    const res = await scimSuspendUser(WS, "does-not-exist", { repo, ...det("e1") });
    expect(res.status).toBe(404);
  });
});

describe("session bulk revoke", () => {
  it("revokes every active session for a user", async () => {
    const repo = fakeRepo();
    await repo.create("Session", WS, { id: "s-a", userId: "u1", revokedAt: null });
    await repo.create("Session", WS, { id: "s-b", userId: "u1", revokedAt: null });
    const n = await revokeAllUserSessions(repo, WS, "u1", new Date(AT));
    expect(n).toBe(2);
  });
});
