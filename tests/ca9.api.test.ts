/**
 * CA9 acceptance tests: REST cursor pagination stability, Idempotency-Key replay, RFC 9457
 * problem+json shapes, MCP scope gating, cross-workspace 404, external share redaction (no
 * guardrailFlag), export byte-stability, webhook HMAC + retry-to-dead-letter, and OAuth
 * refresh-token reuse → family revoke.
 *
 * Integration tests against the sandbox SQLite DB. Each test starts from a clean DB.
 */

import { beforeEach, describe, expect, it } from "vitest";
import { buildFixture, resetDatabase, configureDeterministicRuntime } from "./fixtures/builder";
import { getRuntime } from "@/server/services/runtime";
import { sha256 } from "@noble/hashes/sha2";
import { hmac } from "@noble/hashes/hmac";
import { utf8ToBytes, bytesToHex } from "@noble/hashes/utils";
import type { AuthContext } from "@/server/auth/types";

import { paginate, encodeCursor, decodeCursor, parseLimit } from "@/server/rest/pagination";
import { withIdempotency } from "@/server/rest/idempotency";
import { toProblem, ApiError, insufficientScope } from "@/server/errors";
import { hasScope, requireScope } from "@/server/rest/scopes";
import { NotFoundError, ForbiddenError, ValidationError } from "@/server/services/errors";
import { callTool, handleJsonRpc } from "@/server/mcp/server";
import { MCP_TOOLS, TOOLS_BY_NAME } from "@/server/mcp/tools";
import { getBusinessCase } from "@/server/services";
import { verifyShareEmail, presentShare } from "@/server/services/shareService";
import { exportBusinessCase } from "@/server/services/exportService";
import {
  signPayload,
  attemptDelivery,
  processWebhookDeliveries,
  webhookFanoutHandler,
  MAX_ATTEMPTS,
  type WebhookSender,
} from "@/server/events/handlers/webhook";
import { createWebhookEndpoint, deleteWebhookEndpoint } from "@/server/services/webhookService";
import { registerDomainEventHandler, resetDomainEventHandlers, dispatchWorkspace } from "@/server/events/outbox";
import { verifyChain } from "@/server/audit/types";
import { issueAuthCode, exchangeCode, rotateRefresh, verifyPkce } from "@/server/rest/oauth";
import { seededIdGen } from "@/lib/ids";
import { fixedClock } from "@/lib/clock";
import { prisma } from "@/server/db/client";

/** CA9-owned tables the shared `resetDatabase` (CA3) doesn't wipe. Cleared between tests here. */
async function wipeCa9Tables(): Promise<void> {
  await prisma.$executeRawUnsafe("PRAGMA foreign_keys=OFF");
  for (const t of [
    "webhookDelivery",
    "webhookEndpoint",
    "shareVisit",
    "externalCollaborator",
    "sharedLink",
    "refreshToken",
    "accessToken",
    "oAuthAuthCode",
    "oAuthClient",
    "idempotencyKey",
    "exportJob",
  ]) {
    await (prisma as unknown as Record<string, { deleteMany(a: unknown): Promise<unknown> }>)[t]!.deleteMany({});
  }
  await prisma.$executeRawUnsafe("PRAGMA foreign_keys=ON");
}

beforeEach(async () => {
  await resetDatabase();
  await wipeCa9Tables();
  resetDomainEventHandlers();
});

function b64url(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("base64url");
}

// ── pagination ───────────────────────────────────────────────────────
describe("cursor pagination", () => {
  it("round-trips a cursor and clamps limit", () => {
    const c = encodeCursor(new Date("2026-01-02T03:04:05.000Z"), "abc");
    expect(decodeCursor(c)).toEqual({ sort: "2026-01-02T03:04:05.000Z", id: "abc" });
    expect(parseLimit(null)).toBe(25);
    expect(parseLimit("50")).toBe(50);
    expect(() => parseLimit("0")).toThrow(ApiError);
    expect(() => parseLimit("101")).toThrow(ApiError);
    expect(() => decodeCursor("!!not-a-cursor!!")).toThrow(ApiError);
  });

  it("is stable under a concurrent insert (no skips, no dupes across pages)", async () => {
    const f = await buildFixture({ seed: "ca9-page" });
    const repo = getRuntime().repo;
    const clock = fixedClock();
    // Insert 5 business cases with explicit, strictly increasing createdAt.
    const ids: string[] = [];
    for (let i = 0; i < 5; i++) {
      const id = `bc-page-${i}`;
      clock.advance(1000);
      await repo.create("BusinessCase", f.workspaceId, {
        id,
        name: `Case ${i}`,
        ownerUserId: f.userId,
        currency: "USD",
        contractLengthMonths: 12,
        frameworkVersionRef: 1,
        lifecycle: "draft",
        levelOfDetail: "LOW",
        createdAt: new Date(clock.now()),
        updatedAt: new Date(clock.now()),
      });
      ids.push(id);
    }

    // Page 1 (limit 2), sorted by createdAt desc — newest first.
    const p1 = await paginate<{ id: string }>(repo, "BusinessCase", f.workspaceId, {
      limit: 2,
      sortField: "createdAt",
      where: { id: { startsWith: "bc-page-" } },
    });
    expect(p1.items.map((x) => x.id)).toEqual(["bc-page-4", "bc-page-3"]);
    expect(p1.nextCursor).toBeTruthy();

    // Concurrent insert AFTER page 1 was read — newest, so it belongs at the already-passed front.
    clock.advance(1000);
    await repo.create("BusinessCase", f.workspaceId, {
      id: "bc-page-new",
      name: "Concurrent",
      ownerUserId: f.userId,
      currency: "USD",
      contractLengthMonths: 12,
      frameworkVersionRef: 1,
      lifecycle: "draft",
      levelOfDetail: "LOW",
      createdAt: new Date(clock.now()),
      updatedAt: new Date(clock.now()),
    });

    // Continue paging from the cursor — must NOT leak the new row into later pages.
    const p2 = await paginate<{ id: string }>(repo, "BusinessCase", f.workspaceId, {
      limit: 2,
      cursor: p1.nextCursor,
      sortField: "createdAt",
      where: { id: { startsWith: "bc-page-" } },
    });
    const p3 = await paginate<{ id: string }>(repo, "BusinessCase", f.workspaceId, {
      limit: 2,
      cursor: p2.nextCursor,
      sortField: "createdAt",
      where: { id: { startsWith: "bc-page-" } },
    });
    const seen = [...p1.items, ...p2.items, ...p3.items].map((x) => x.id);
    // Exactly the original 5, in order, each once. "bc-page-new" excluded by the where filter,
    // proving the keyset walk never revisited the front where the concurrent insert landed.
    expect(seen).toEqual(["bc-page-4", "bc-page-3", "bc-page-2", "bc-page-1", "bc-page-0"]);
    expect(new Set(seen).size).toBe(seen.length);
  });
});

// ── idempotency ──────────────────────────────────────────────────────
describe("idempotency", () => {
  it("replays the stored response and runs the producer once", async () => {
    const f = await buildFixture({ seed: "ca9-idem" });
    const repo = getRuntime().repo;
    let runs = 0;
    const produce = async () => {
      runs++;
      return { statusCode: 201, body: { id: `made-${runs}` } };
    };
    const key = "idem-key-1";
    const first = await withIdempotency(repo, { workspaceId: f.workspaceId, route: "POST /x", key, idGen: getRuntime().idGen }, produce);
    const second = await withIdempotency(repo, { workspaceId: f.workspaceId, route: "POST /x", key, idGen: getRuntime().idGen }, produce);
    expect(runs).toBe(1);
    expect(first.replayed).toBe(false);
    expect(second.replayed).toBe(true);
    expect(second.body).toEqual(first.body);
    expect(second.statusCode).toBe(201);
  });

  it("does not persist when no key is supplied", async () => {
    const f = await buildFixture({ seed: "ca9-idem2" });
    const repo = getRuntime().repo;
    let runs = 0;
    const produce = async () => ({ statusCode: 200, body: { runs: ++runs } });
    await withIdempotency(repo, { workspaceId: f.workspaceId, route: "POST /y", key: null, idGen: getRuntime().idGen }, produce);
    await withIdempotency(repo, { workspaceId: f.workspaceId, route: "POST /y", key: null, idGen: getRuntime().idGen }, produce);
    expect(runs).toBe(2);
  });
});

// ── problem+json shapes ──────────────────────────────────────────────
describe("RFC 9457 problem shapes", () => {
  it("maps each service/api error to the right status + code", () => {
    expect(toProblem(new NotFoundError("BusinessCase", "x"))).toMatchObject({ status: 404, code: "not_found" });
    expect(toProblem(new ForbiddenError("edit", "BusinessCase"))).toMatchObject({ status: 403, code: "forbidden" });
    expect(toProblem(new ValidationError("bad", { a: 1 }))).toMatchObject({ status: 422, code: "validation", errors: { a: 1 } });
    expect(toProblem(new ApiError(429, "rate_limited", "slow down"))).toMatchObject({ status: 429, code: "rate_limited" });
    expect(toProblem(insufficientScope("cases:write", ["cases:read"]))).toMatchObject({
      status: 403,
      code: "insufficient_scope",
      requiredScope: "cases:write",
    });
    expect(toProblem(new Error("boom"))).toMatchObject({ status: 500, code: "internal" });
    const p = toProblem(new NotFoundError("X"));
    expect(p.type).toMatch(/^https:\/\//);
    expect(typeof p.title).toBe("string");
  });
});

// ── MCP scope gating + inventory ─────────────────────────────────────
describe("MCP scope gating", () => {
  function ctxWithScopes(base: AuthContext, scopes: string[]): AuthContext {
    return { ...base, scopes, via: "mcp" };
  }

  it("rejects a write tool called with only a read scope, naming the missing scope", async () => {
    const f = await buildFixture({ seed: "ca9-mcp" });
    const readCtx = ctxWithScopes(f.ctx, ["cases:read"]);
    await expect(callTool(readCtx, "business_case_update", { business_case_id: f.businessCaseId, to: "editing" })).rejects.toMatchObject({
      code: "insufficient_scope",
      extra: { requiredScope: "cases:write" },
    });
  });

  it("allows a read tool with the read scope and reaches the service", async () => {
    const f = await buildFixture({ seed: "ca9-mcp2" });
    const readCtx = ctxWithScopes(f.ctx, ["cases:read"]);
    const result = (await callTool(readCtx, "business_case_get", { business_case_id: f.businessCaseId })) as { id: string };
    expect(result.id).toBe(f.businessCaseId);
  });

  it("tools/list returns the full §B.6 inventory with snake_case names + required scopes", async () => {
    const f = await buildFixture({ seed: "ca9-mcp3" });
    const res = await handleJsonRpc({ ...f.ctx, scopes: ["admin:*"], via: "mcp" }, { jsonrpc: "2.0", id: 1, method: "tools/list" });
    const tools = (res?.result as { tools: Array<{ name: string; _meta: { scope: string } }> }).tools;
    expect(tools.length).toBe(MCP_TOOLS.length);
    expect(tools.length).toBe(23); // 10 read + 13 write per §B.6
    for (const t of tools) expect(t.name).toMatch(/^[a-z0-9_]+$/);
    expect(TOOLS_BY_NAME.get("business_case_update")?.scope).toBe("cases:write");
    expect(TOOLS_BY_NAME.get("convert_calculation")?.scope).toBe("metrics:write");
    expect(TOOLS_BY_NAME.get("measurement_record")?.scope).toBe("metrics:write");
  });

  it("hasScope honors wildcards", () => {
    const base = { scopes: ["cases:read"] } as AuthContext;
    expect(hasScope(base, "cases:read")).toBe(true);
    expect(hasScope(base, "cases:write")).toBe(false);
    expect(hasScope({ scopes: ["admin:*"] } as AuthContext, "webhooks:admin")).toBe(true);
    expect(hasScope({ scopes: ["cases:*"] } as AuthContext, "cases:write")).toBe(true);
    expect(() => requireScope(base, "cases:write")).toThrow(ApiError);
  });
});

// ── cross-workspace 404 ──────────────────────────────────────────────
describe("cross-workspace isolation", () => {
  it("returns 404 (null) for a case id from another workspace", async () => {
    const a = await buildFixture({ seed: "ca9-orgA" });
    const aCaseId = a.businessCaseId;
    const b = await buildFixture({ seed: "ca9-orgB" });
    // Org B context asking for Org A's case → not found, never a 403 oracle.
    const viaB = await getBusinessCase({ ...b.ctx, scopes: ["cases:read"] }, aCaseId);
    expect(viaB).toBeNull();
    // MCP surface: same result via the tool.
    const viaBTool = await callTool({ ...b.ctx, scopes: ["cases:read"], via: "mcp" }, "business_case_get", { business_case_id: aCaseId });
    expect(viaBTool).toBeNull();
  });
});

// ── share redaction ──────────────────────────────────────────────────
describe("external share redaction", () => {
  async function makeShare(
    f: Awaited<ReturnType<typeof buildFixture>>,
    scope = "view",
    requireEmailVerify = false,
  ): Promise<string> {
    const repo = getRuntime().repo;
    const token = `share-${f.businessCaseId}`;
    await repo.createChild("SharedLink", {
      id: `sl-${f.businessCaseId}`,
      workspaceId: f.workspaceId,
      businessCaseId: f.businessCaseId,
      token,
      accessLevel: "present_readonly",
      scope,
      requireEmailVerify,
      revokedAt: null,
      expiresAt: null,
    });
    return token;
  }

  it("present DTO carries no guardrailFlag, financial, or pii fields", async () => {
    const f = await buildFixture({ seed: "ca9-share" });
    const token = await makeShare(f);
    const dto = await presentShare(token);
    expect(dto).not.toBeNull();
    const serialized = JSON.stringify(dto);
    expect(serialized).not.toContain("guardrailFlag");
    expect(serialized).not.toContain("roi");
    expect(serialized).not.toContain("email");
    expect(serialized).not.toContain("Minor");
    expect(dto!.businessCase.name).toBe("Contoso Expansion");
    expect(Array.isArray(dto!.scenarios)).toBe(true);
  });

  it("verify email stub marks a verified collaborator; unknown token → 404", async () => {
    const f = await buildFixture({ seed: "ca9-share2" });
    const token = await makeShare(f);
    const res = await verifyShareEmail(token, "buyer@contoso.example");
    expect(res.verified).toBe(true);
    expect(res.businessCaseId).toBe(f.businessCaseId);
    const collab = await getRuntime().repo.findFirstChild<{ verified: boolean }>("ExternalCollaborator", { id: res.collaboratorId });
    expect(collab?.verified).toBe(true);
    await expect(verifyShareEmail("nope", "x@y.com")).rejects.toBeInstanceOf(NotFoundError);
    await expect(verifyShareEmail(token, "not-an-email")).rejects.toBeInstanceOf(ValidationError);
  });

  it("present returns null for an unknown/revoked token (mapped to 404 at the route)", async () => {
    await buildFixture({ seed: "ca9-share3" });
    expect(await presentShare("does-not-exist")).toBeNull();
  });

  // ── share-verify gap regression (Medium) ────────────────────────────
  // requireEmailVerify was previously set-but-ignored: /present served content regardless.
  it("requireEmailVerify link: present is 401 before verify, 200 after; financials always absent", async () => {
    const f = await buildFixture({ seed: "ca9-share-verify" });
    const token = await makeShare(f, "view", /* requireEmailVerify */ true);

    // Before verification: 401 (unauthorized), no DTO leaked.
    await expect(presentShare(token)).rejects.toMatchObject({ status: 401 });
    // A blank / bogus proof is also rejected.
    await expect(presentShare(token, { verificationProof: "not-a-collaborator" })).rejects.toMatchObject({ status: 401 });

    // Complete the /verify email stub, then present WITH the minted proof → 200.
    const verified = await verifyShareEmail(token, "buyer@contoso.example");
    const dto = await presentShare(token, { verificationProof: verified.collaboratorId });
    expect(dto).not.toBeNull();
    const serialized = JSON.stringify(dto);
    expect(serialized).not.toContain("Minor");
    expect(serialized).not.toContain("roi");
    expect(serialized).not.toContain("investment");
    expect(serialized).not.toContain("guardrailFlag");

    // A proof minted for a DIFFERENT link must not authorize this one.
    const other = await buildFixture({ seed: "ca9-share-verify-other" });
    const otherToken = await makeShare(other, "view", true);
    const otherVerified = await verifyShareEmail(otherToken, "buyer@contoso.example");
    await expect(presentShare(token, { verificationProof: otherVerified.collaboratorId })).rejects.toMatchObject({ status: 401 });
  });

  it("open link (requireEmailVerify=false): present returns the DTO directly, financials absent", async () => {
    const f = await buildFixture({ seed: "ca9-share-open" });
    const token = await makeShare(f, "view", /* requireEmailVerify */ false);
    const dto = await presentShare(token);
    expect(dto).not.toBeNull();
    const serialized = JSON.stringify(dto);
    expect(serialized).not.toContain("Minor");
    expect(serialized).not.toContain("roi");
    expect(serialized).not.toContain("investment");
  });
});

// ── export byte-stability ────────────────────────────────────────────
describe("export byte-stability", () => {
  it("produces identical bytes across two identical seeded builds (json/csv/md)", async () => {
    const run = async (fmt: "json" | "csv" | "md") => {
      await resetDatabase();
      const f = await buildFixture({ seed: "ca9-export" });
      // resetDatabase does not wipe ExportJob; clear it so the deterministic job id doesn't collide.
      await getRuntime().repo.deleteManyChild("ExportJob", {});
      const r = await exportBusinessCase(f.ctx, { businessCaseId: f.businessCaseId, format: fmt });
      return r.body;
    };
    for (const fmt of ["json", "csv", "md"] as const) {
      const a = await run(fmt);
      const b = await run(fmt);
      expect(a).toBe(b);
      expect(a.length).toBeGreaterThan(0);
    }
  });

  it("slides export is stubbed", async () => {
    const f = await buildFixture({ seed: "ca9-slides" });
    const r = await exportBusinessCase(f.ctx, { businessCaseId: f.businessCaseId, format: "slides" });
    expect(r.status).toBe("stubbed");
    expect(JSON.parse(r.body)).toEqual({ status: "stubbed" });
  });
});

// ── webhooks: HMAC + retry-to-dead-letter ────────────────────────────
describe("webhook delivery", () => {
  it("signs the payload with HMAC-SHA256 verifiably", () => {
    const sig = signPayload("secret-key", "hello");
    // Independent recompute must match.
    const expected = bytesToHex(hmac(sha256, utf8ToBytes("secret-key"), utf8ToBytes("hello")));
    expect(sig).toBe(expected);
  });

  it("retries with backoff then dead-letters after MAX_ATTEMPTS failures", async () => {
    const f = await buildFixture({ seed: "ca9-wh" });
    const clock = fixedClock();
    const rt = getRuntime();
    const ep = await createWebhookEndpoint(f.ctx, { url: "https://hooks.example/ingest", secret: "supersecret", eventTypes: "*" });

    // Fan out one event into a delivery.
    await rt.repo.create("DomainEvent", f.workspaceId, {
      id: "evt-1",
      type: "business_case.created",
      entityType: "BusinessCase",
      entityId: f.businessCaseId,
      payloadJson: { hello: "world" },
      dispatched: false,
    });
    await webhookFanoutHandler(
      { id: "evt-1", workspaceId: f.workspaceId, type: "business_case.created", entityType: "BusinessCase", entityId: f.businessCaseId, payloadJson: { hello: "world" }, dispatched: false, createdAt: clock.date() },
      { repo: rt.repo, clock, idGen: seededIdGen("wh") },
    );

    const failing: WebhookSender = async () => ({ ok: false, status: 500, error: "HTTP 500" });
    let deadLettered = false;
    let signedHeaderSeen = false;
    const spySender: WebhookSender = async (args) => {
      if (args.headers["OpenValue-Signature"]?.startsWith("sha256=")) signedHeaderSeen = true;
      return failing(args);
    };

    // Drive attempts until dead-letter (advance clock past each backoff).
    for (let i = 0; i < MAX_ATTEMPTS + 2; i++) {
      const processed = await processWebhookDeliveries({ repo: rt.repo, clock, idGen: seededIdGen("wh2"), sender: spySender });
      if (processed === 0) break;
      clock.advance(4_000_000); // beyond the largest backoff
    }
    const delivery = await rt.repo.findFirstChild<{ status: string; attempts: number }>("WebhookDelivery", { endpointId: ep.id });
    deadLettered = delivery?.status === "dead_letter";
    expect(signedHeaderSeen).toBe(true);
    expect(deadLettered).toBe(true);
    expect(delivery?.attempts).toBe(MAX_ATTEMPTS);
  });

  it("marks delivered on a 2xx and stops retrying", async () => {
    const f = await buildFixture({ seed: "ca9-wh2" });
    const clock = fixedClock();
    const rt = getRuntime();
    const ep = await createWebhookEndpoint(f.ctx, { url: "https://hooks.example/ok", secret: "supersecret", eventTypes: "business_case.created" });
    await webhookFanoutHandler(
      { id: "evt-ok", workspaceId: f.workspaceId, type: "business_case.created", entityType: "BusinessCase", entityId: f.businessCaseId, payloadJson: {}, dispatched: false, createdAt: clock.date() },
      { repo: rt.repo, clock, idGen: seededIdGen("whok") },
    );
    const okSender: WebhookSender = async () => ({ ok: true, status: 200 });
    await processWebhookDeliveries({ repo: rt.repo, clock, idGen: seededIdGen("whok2"), sender: okSender });
    const delivery = await rt.repo.findFirstChild<{ status: string }>("WebhookDelivery", { endpointId: ep.id });
    expect(delivery?.status).toBe("delivered");
  });

  it("fan-out via the real outbox dispatch enqueues a delivery", async () => {
    const f = await buildFixture({ seed: "ca9-wh3" });
    const rt = getRuntime();
    registerDomainEventHandler("*", webhookFanoutHandler);
    await createWebhookEndpoint(f.ctx, { url: "https://hooks.example/x", secret: "supersecret", eventTypes: "*" });
    await rt.repo.create("DomainEvent", f.workspaceId, {
      id: "evt-out", type: "custom.thing", entityType: "X", entityId: "1", payloadJson: {}, dispatched: false,
    });
    await dispatchWorkspace(rt.repo, f.workspaceId, { clock: rt.clock, idGen: rt.idGen });
    const deliveries = await rt.repo.findManyChild<{ eventId: string }>("WebhookDelivery", { eventId: "evt-out" });
    expect(deliveries.length).toBe(1);
  });
});

// ── webhook endpoint provisioning: audit + DomainEvent (A1 regression) ─
describe("webhook endpoint provisioning audit", () => {
  it("create + delete route through the kernel: AuditEvent + DomainEvent per op, chain intact", async () => {
    const f = await buildFixture({ seed: "ca9-wh-audit" });
    const rt = getRuntime();

    const ep = await createWebhookEndpoint(f.ctx, {
      url: "https://hooks.example/ingest",
      secret: "supersecret",
      eventTypes: "*",
    });

    // A webhook.created AuditEvent exists and the hash chain still verifies.
    const createdAudits = await rt.repo.findMany<{ action: string; outcome: string; objectId: string | null }>(
      "AuditEvent",
      f.workspaceId,
      { action: "webhook.created" },
    );
    expect(createdAudits.some((a) => a.outcome === "success" && a.objectId === ep.id)).toBe(true);
    expect(await verifyChain(rt.repo, f.workspaceId)).toEqual({ ok: true });

    // A webhook.created DomainEvent was emitted in the same tx (and carries no secret).
    const createdEvents = await rt.repo.findMany<{ type: string; entityId: string; payloadJson: unknown }>(
      "DomainEvent",
      f.workspaceId,
      { type: "webhook.created" },
    );
    expect(createdEvents.some((e) => e.entityId === ep.id)).toBe(true);
    expect(JSON.stringify(createdEvents)).not.toContain("supersecret");

    await deleteWebhookEndpoint(f.ctx, ep.id);

    // A webhook.deleted AuditEvent + DomainEvent exist; chain still verifies; row is gone.
    const deletedAudits = await rt.repo.findMany<{ action: string; outcome: string; objectId: string | null }>(
      "AuditEvent",
      f.workspaceId,
      { action: "webhook.deleted" },
    );
    expect(deletedAudits.some((a) => a.outcome === "success" && a.objectId === ep.id)).toBe(true);
    const deletedEvents = await rt.repo.findMany<{ type: string; entityId: string }>(
      "DomainEvent",
      f.workspaceId,
      { type: "webhook.deleted" },
    );
    expect(deletedEvents.some((e) => e.entityId === ep.id)).toBe(true);
    expect(await verifyChain(rt.repo, f.workspaceId)).toEqual({ ok: true });
    expect(await rt.repo.findById("WebhookEndpoint", f.workspaceId, ep.id)).toBeNull();
  });
});

// ── OAuth PKCE + refresh reuse ───────────────────────────────────────
describe("OAuth refresh reuse", () => {
  it("verifies PKCE S256", () => {
    const verifier = "the-verifier-string-1234567890";
    const challenge = b64url(sha256(utf8ToBytes(verifier)));
    expect(verifyPkce("S256", verifier, challenge)).toBe(true);
    expect(verifyPkce("S256", "wrong", challenge)).toBe(false);
    expect(verifyPkce("plain", "abc", "abc")).toBe(true);
  });

  it("reusing a rotated refresh token revokes the whole family", async () => {
    const f = await buildFixture({ seed: "ca9-oauth" });
    const rt = getRuntime();
    const deps = { repo: rt.repo, clock: fixedClock(), idGen: seededIdGen("oauth") };
    await rt.repo.create("OAuthClient", f.workspaceId, {
      id: "client-row",
      clientId: "app-1",
      clientSecret: null,
      redirectUrisJson: ["https://app.example/cb"],
      grantTypesJson: ["authorization_code", "refresh_token"],
      dynamic: false,
    });
    const verifier = "verifier-abcdefghijklmnop-1234567890";
    const challenge = b64url(sha256(utf8ToBytes(verifier)));
    const code = await issueAuthCode(deps, {
      clientId: "app-1",
      userId: f.userId,
      scopes: ["cases:read"],
      codeChallenge: challenge,
      codeChallengeMethod: "S256",
      redirectUri: "https://app.example/cb",
    });
    const first = await exchangeCode(deps, { code, codeVerifier: verifier, redirectUri: "https://app.example/cb", clientId: "app-1" });
    expect(first.refresh_token).toContain("ov_ort_");

    // Rotate once: valid.
    const rotated = await rotateRefresh(deps, { refreshToken: first.refresh_token, clientId: "app-1" });
    expect(rotated.refresh_token).not.toBe(first.refresh_token);

    // Reuse the ORIGINAL (now-used) refresh token → detected → family revoked, and the fresh
    // token is revoked too, so it can no longer rotate.
    await expect(rotateRefresh(deps, { refreshToken: first.refresh_token, clientId: "app-1" })).rejects.toMatchObject({ code: "invalid_grant" });
    await expect(rotateRefresh(deps, { refreshToken: rotated.refresh_token, clientId: "app-1" })).rejects.toBeInstanceOf(ApiError);

    const all = await rt.repo.findManyChild<{ revokedAt: Date | null }>("RefreshToken", { userId: f.userId });
    expect(all.length).toBeGreaterThanOrEqual(2);
    expect(all.every((t) => t.revokedAt !== null)).toBe(true);
  });
});
