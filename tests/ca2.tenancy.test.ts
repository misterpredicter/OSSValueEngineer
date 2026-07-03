/**
 * CA2 tenancy + audit + secrets integration suite (T7–T11, T34–T37, T42–T43) against the dev
 * SQLite DB (run `npm run db:setup` first). Covers: cross-tenant 404 via TenantRepo, forged-header
 * immunity in buildAuthContext, hash-chained audit + tamper detection, write-only secrets with
 * ciphertext-only-at-rest, and dev auto-login.
 */

import { beforeEach, afterEach, describe, expect, it } from "vitest";
import { prisma } from "@/server/db/client";
import { resetDatabase, configureDeterministicRuntime } from "./fixtures/builder";
import type { TenantRepo } from "@/server/db/tenantRepo";
import { NotFoundError } from "@/server/services/errors";
import { HashChainedAuditWriter, verifyChain } from "@/server/audit/types";
import { fixedClock } from "@/lib/clock";
import { seededIdGen } from "@/lib/ids";
import { buildAuthContext } from "@/server/auth/context";
import { createPat } from "@/server/auth/tokens";
import { issueSession, revokeSession, SESSION_COOKIE } from "@/server/auth/sessions";
import { setSecret, getSecretMeta, readSecretForConnector } from "@/server/services/secretService";
import { systemContext } from "@/server/auth/types";

let repo: TenantRepo;

async function makeWorkspace(id: string, slug: string): Promise<void> {
  await repo.createChild("Workspace", { id, name: `WS ${slug}`, slug });
}
async function makeUser(wsId: string, userId: string, orgRole: string): Promise<void> {
  await repo.create("User", wsId, { id: userId, email: `${userId}@ex.com`, orgRole, status: "active" });
}

beforeEach(async () => {
  await resetDatabase();
  // Clear tables the CA3 builder's WIPE_ORDER does not touch but CA2 uses.
  for (const m of ["secret", "integration", "accessToken", "refreshToken", "session", "aclEntry"] as const) {
    await (prisma as unknown as Record<string, { deleteMany(a: unknown): Promise<unknown> }>)[m]!.deleteMany({});
  }
  repo = configureDeterministicRuntime("ca2-tenancy");
});

afterEach(() => {
  delete process.env.OPENVALUE_DEV_AUTOLOGIN;
});

describe("cross-tenant isolation via TenantRepo (T7–T11)", () => {
  it("a row created in tenant A is invisible to tenant B (404, not 403)", async () => {
    await makeWorkspace("wsA", "a");
    await makeWorkspace("wsB", "b");
    const bc = await repo.create<{ id: string }>("BusinessCase", "wsA", {
      id: "bc-a",
      name: "A case",
      ownerUserId: "uA",
      frameworkVersionRef: 1,
    });

    // Read from the wrong tenant → not found (null), never another tenant's row.
    expect(await repo.findById("BusinessCase", "wsB", bc.id)).toBeNull();

    // Update/delete from the wrong tenant → NotFoundError (404 semantics), never a 403.
    await expect(repo.updateById("BusinessCase", "wsB", bc.id, { name: "hax" })).rejects.toBeInstanceOf(NotFoundError);
    await expect(repo.findByIdOrThrow("BusinessCase", "wsB", bc.id)).rejects.toBeInstanceOf(NotFoundError);

    // The owning tenant still sees it unchanged.
    const still = await repo.findById<{ name: string }>("BusinessCase", "wsA", bc.id);
    expect(still?.name).toBe("A case");
  });

  it("stamps workspaceId server-side, ignoring a client-supplied one", async () => {
    await makeWorkspace("wsA", "a2");
    const row = await repo.create<{ workspaceId: string }>("BusinessCase", "wsA", {
      id: "bc-stamp",
      workspaceId: "wsEVIL", // should be overwritten
      name: "x",
      ownerUserId: "u",
      frameworkVersionRef: 1,
    });
    expect(row.workspaceId).toBe("wsA");
  });
});

describe("forged-header immunity", () => {
  it("derives identity only from the bearer token, ignoring spoofed headers/body", async () => {
    await makeWorkspace("wsReal", "real");
    await makeUser("wsReal", "uReal", "member");
    const pat = await createPat(
      repo,
      { workspaceId: "wsReal", userId: "uReal", scopes: ["cases:read"] },
      { clock: fixedClock(), idGen: seededIdGen("pat") },
    );

    const req = new Request("https://app.local/api/v1/business-cases", {
      headers: {
        authorization: `Bearer ${pat.token}`,
        "x-workspace-id": "wsEVIL",
        "x-org-role": "owner",
        role: "owner",
        "x-user-id": "attacker",
      },
    });
    const ctx = await buildAuthContext(req, "rest", { repo, clock: fixedClock() });
    expect(ctx).not.toBeNull();
    expect(ctx!.workspaceId).toBe("wsReal"); // NOT wsEVIL
    expect(ctx!.orgRole).toBe("member"); // NOT owner
    expect(ctx!.principal.id).toBe("uReal"); // NOT attacker
    expect(ctx!.scopes).toContain("cases:read");
  });

  it("returns null (anonymous) when only forged headers are present, no valid credential", async () => {
    const req = new Request("https://app.local/x", {
      headers: { "x-workspace-id": "wsEVIL", "x-org-role": "owner" },
    });
    expect(await buildAuthContext(req, "rest", { repo, clock: fixedClock() })).toBeNull();
  });

  it("rejects an unknown bearer token", async () => {
    const req = new Request("https://app.local/x", { headers: { authorization: "Bearer ov_pat_deadbeef" } });
    expect(await buildAuthContext(req, "rest", { repo, clock: fixedClock() })).toBeNull();
  });
});

describe("session resolution via buildAuthContext", () => {
  it("resolves a session cookie and stops after revoke", async () => {
    await makeWorkspace("wsS", "s");
    await makeUser("wsS", "uS", "admin");
    const { session, cookie } = await issueSession(repo, { workspaceId: "wsS", userId: "uS" }, { idGen: seededIdGen("sess") });

    const req = new Request("https://app.local/x", {
      headers: { cookie: `${SESSION_COOKIE}=${encodeURIComponent(cookie)}` },
    });
    const ctx = await buildAuthContext(req, "ui", { repo, clock: fixedClock() });
    expect(ctx?.principal.id).toBe("uS");
    expect(ctx?.orgRole).toBe("admin");

    await revokeSession(repo, session.id, new Date());
    expect(await buildAuthContext(req, "ui", { repo, clock: fixedClock() })).toBeNull();
  });
});

describe("hash-chained audit (T42–T43)", () => {
  const writer = new HashChainedAuditWriter();
  const deps = { clock: fixedClock(), idGen: seededIdGen("audit") };

  async function writeEvent(ws: string, action: string): Promise<void> {
    await writer.write(repo, { workspaceId: ws, actorType: "user", actorId: "u", action, outcome: "success", surface: "ui" }, deps);
  }

  it("assigns dense monotonic seq and verifies an intact chain", async () => {
    await makeWorkspace("wsAudit", "audit");
    await writeEvent("wsAudit", "a.one");
    await writeEvent("wsAudit", "a.two");
    await writeEvent("wsAudit", "a.three");

    const rows = await repo.findMany<{ seq: number }>("AuditEvent", "wsAudit", {}, { orderBy: { seq: "asc" } });
    expect(rows.map((r) => r.seq)).toEqual([1, 2, 3]);
    expect(await verifyChain(repo, "wsAudit")).toEqual({ ok: true });
  });

  it("detects a tampered row", async () => {
    await makeWorkspace("wsT", "t");
    await writeEvent("wsT", "a.one");
    await writeEvent("wsT", "a.two");
    const first = await repo.findFirst<{ id: string }>("AuditEvent", "wsT", { seq: 1 });
    // Mutate a hashed field WITHOUT recomputing the hash → chain breaks.
    await repo.updateById("AuditEvent", "wsT", first!.id, { action: "a.TAMPERED" });

    const res = await verifyChain(repo, "wsT");
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.brokenSeq).toBe(1);
  });

  it("stores only references, never raw PII/values", async () => {
    await makeWorkspace("wsP", "p");
    await writer.write(
      repo,
      { workspaceId: "wsP", actorType: "user", actorId: "u", action: "business_case.update", outcome: "success", surface: "ui", beforeRef: "BusinessCase:bc1", afterRef: "BusinessCase:bc1" },
      deps,
    );
    const row = await repo.findFirst<Record<string, unknown>>("AuditEvent", "wsP", { seq: 1 });
    const dump = JSON.stringify(row);
    expect(dump).toContain("BusinessCase:bc1"); // a reference, fine
    expect(dump).not.toMatch(/password|secret|ciphertext/i);
  });
});

describe("write-only secrets (T34–T37)", () => {
  it("stores ciphertext only, never returns plaintext, and decrypts internally", async () => {
    await makeWorkspace("wsSec", "sec");
    await repo.create("Integration", "wsSec", { id: "int1", kind: "crm", connectorId: "salesforce", configJson: {}, status: "disconnected" });
    const ctx = systemContext("wsSec"); // owner → admin

    const meta = await setSecret(ctx, { integrationId: "int1", plaintext: "s3cr3t-token-value" });
    expect(meta.hasSecret).toBe(true);
    expect(meta.hintLast4).toBe("alue");

    // Meta read never carries the plaintext.
    const readMeta = await getSecretMeta(ctx, "int1");
    expect(readMeta.hasSecret).toBe(true);
    expect(JSON.stringify(readMeta)).not.toContain("s3cr3t-token-value");

    // The stored row is ciphertext-only.
    const row = await repo.findFirst<Record<string, unknown>>("Secret", "wsSec", { integrationId: "int1" });
    expect(row).toBeTruthy();
    expect(JSON.stringify(row)).not.toContain("s3cr3t-token-value");
    expect(typeof row!.ciphertext).toBe("string");
    expect((row!.ciphertext as string).length).toBeGreaterThan(0);

    // Internal connector decrypt round-trips.
    expect(await readSecretForConnector(ctx, "int1")).toBe("s3cr3t-token-value");
  });

  it("flips Integration.hasSecret and replaces a prior secret", async () => {
    await makeWorkspace("wsSec2", "sec2");
    await repo.create("Integration", "wsSec2", { id: "int2", kind: "crm", connectorId: "hubspot", configJson: {}, status: "disconnected" });
    const ctx = systemContext("wsSec2");
    await setSecret(ctx, { integrationId: "int2", plaintext: "first" });
    await setSecret(ctx, { integrationId: "int2", plaintext: "second" });
    const rows = await repo.findMany<{ id: string }>("Secret", "wsSec2", { integrationId: "int2" });
    expect(rows).toHaveLength(1); // replaced, not appended
    expect(await readSecretForConnector(ctx, "int2")).toBe("second");
  });
});

describe("dev auto-login", () => {
  it("authenticates as the seed admin only when OPENVALUE_DEV_AUTOLOGIN=1", async () => {
    await makeWorkspace("wsDev", "dev");
    await makeUser("wsDev", "adminDev", "owner");

    const req = new Request("https://app.local/x");
    // Off by default.
    expect(await buildAuthContext(req, "ui", { repo, clock: fixedClock() })).toBeNull();

    process.env.OPENVALUE_DEV_AUTOLOGIN = "1";
    const ctx = await buildAuthContext(req, "ui", { repo, clock: fixedClock() });
    expect(ctx?.principal.id).toBe("adminDev");
    expect(ctx?.orgRole).toBe("owner");
  });
});
