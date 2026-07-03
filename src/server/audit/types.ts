/**
 * Audit writer (CA2-owned). Services write every mutation's audit record through the
 * `AuditWriter` interface; the concrete `HashChainedAuditWriter` below is the hardened CA2
 * implementation. `ProvisionalAuditWriter` is kept as a backward-compatible alias so CA3's
 * runtime + the fixture builder (which imported it) keep working unchanged.
 *
 * Guarantees:
 *  - append-only, per-workspace **monotonic `seq`** (a dense 1..N sequence; the schema's
 *    `@@unique([workspaceId, seq])` makes a concurrent double-append fail rather than fork the chain),
 *  - `hash = sha256(prevHash + canonical(record-without-hash))` via `@noble/hashes`,
 *  - only **references** (objectType/objectId, before/after refs) are stored — never raw
 *    PII/secret values, so an audit dump can never leak sensitive data (R16),
 *  - `verifyChain(repo, workspaceId)` recomputes the whole chain and reports the first break.
 */

import { sha256 } from "@noble/hashes/sha2";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils";
import { canonicalize } from "@/lib/canonicalize";
import type { Clock } from "@/lib/clock";
import type { IdGen } from "@/lib/ids";
import type { TenantRepo } from "../db/tenantRepo";

export interface AuditInput {
  workspaceId: string;
  actorType: string; // user|service|agent
  actorId?: string | null;
  onBehalfOf?: string | null;
  action: string; // e.g. business_case.create
  objectType?: string | null;
  objectId?: string | null;
  outcome: string; // success|denied|error
  reasonCode?: string | null;
  surface: string; // ui|rest|mcp|agent|sync|seed
  scopesUsed?: string | null;
  beforeRef?: string | null;
  afterRef?: string | null;
  requestId?: string | null;
  provenanceTags?: string | null;
}

export interface AuditDeps {
  clock: Clock;
  idGen: IdGen;
}

export interface AuditWriter {
  /**
   * Append one audit event inside the caller's transaction (`repo` is the tx-bound repo).
   * Computes the next per-workspace `seq` and the chained `hash`.
   */
  write(repo: TenantRepo, input: AuditInput, deps: AuditDeps): Promise<void>;
}

interface AuditRow {
  seq: number;
  prevHash: string | null;
  hash: string;
}

/**
 * The canonical, hashed projection of an audit record — the EXACT field set + ordering that both
 * the writer and `verifyChain` feed to `canonicalize`. Kept in one place so the two can never
 * drift (a drift would make every chain fail to verify). `timestamp` is normalized to an ISO
 * string; only references are included (no raw values).
 */
export function auditHashRecord(fields: {
  workspaceId: string;
  seq: number;
  timestamp: string;
  actorType: string;
  actorId: string | null;
  onBehalfOf: string | null;
  action: string;
  objectType: string | null;
  objectId: string | null;
  outcome: string;
  reasonCode: string | null;
  surface: string;
  scopesUsed: string | null;
  beforeRef: string | null;
  afterRef: string | null;
  requestId: string | null;
  provenanceTags: string | null;
  prevHash: string | null;
}): Record<string, unknown> {
  return { ...fields };
}

/** Compute the chained hash for a record projection. */
export function computeAuditHash(prevHash: string | null, record: Record<string, unknown>): string {
  return bytesToHex(sha256(utf8ToBytes((prevHash ?? "") + canonicalize(record))));
}

/** Hardened, append-only, hash-chained audit writer (CA2). */
export class HashChainedAuditWriter implements AuditWriter {
  async write(repo: TenantRepo, input: AuditInput, deps: AuditDeps): Promise<void> {
    // Highest existing seq for this workspace (monotonic, per-workspace, dense 1..N).
    const last = await repo.findFirst<AuditRow>(
      "AuditEvent",
      input.workspaceId,
      {},
      { orderBy: { seq: "desc" } },
    );
    const seq = (last?.seq ?? 0) + 1;
    const prevHash = last?.hash ?? null;
    const timestamp = deps.clock.date();

    const record = auditHashRecord({
      workspaceId: input.workspaceId,
      seq,
      timestamp: timestamp.toISOString(),
      actorType: input.actorType,
      actorId: input.actorId ?? null,
      onBehalfOf: input.onBehalfOf ?? null,
      action: input.action,
      objectType: input.objectType ?? null,
      objectId: input.objectId ?? null,
      outcome: input.outcome,
      reasonCode: input.reasonCode ?? null,
      surface: input.surface,
      scopesUsed: input.scopesUsed ?? null,
      beforeRef: input.beforeRef ?? null,
      afterRef: input.afterRef ?? null,
      requestId: input.requestId ?? null,
      provenanceTags: input.provenanceTags ?? null,
      prevHash,
    });
    const hash = computeAuditHash(prevHash, record);

    await repo.create("AuditEvent", input.workspaceId, {
      id: deps.idGen.next(),
      seq,
      timestamp,
      actorType: input.actorType,
      actorId: input.actorId ?? null,
      onBehalfOf: input.onBehalfOf ?? null,
      action: input.action,
      objectType: input.objectType ?? null,
      objectId: input.objectId ?? null,
      outcome: input.outcome,
      reasonCode: input.reasonCode ?? null,
      surface: input.surface,
      scopesUsed: input.scopesUsed ?? null,
      beforeRef: input.beforeRef ?? null,
      afterRef: input.afterRef ?? null,
      requestId: input.requestId ?? null,
      provenanceTags: input.provenanceTags ?? null,
      prevHash,
      hash,
    });
  }
}

/**
 * Backward-compatible alias. CA3's runtime + the fixture builder import `ProvisionalAuditWriter`;
 * it now IS the hardened writer.
 */
export const ProvisionalAuditWriter = HashChainedAuditWriter;

/**
 * Verify a workspace's audit chain: confirm `seq` is a dense 1..N sequence and recompute each
 * row's hash from the prior hash. Returns the first break, or `{ ok: true }` when intact. A
 * tampered field (or a re-ordered/renumbered row) fails here.
 */
export async function verifyChain(
  repo: TenantRepo,
  workspaceId: string,
): Promise<{ ok: true } | { ok: false; brokenSeq: number; reason: string }> {
  const rows = await repo.findMany<Record<string, unknown>>(
    "AuditEvent",
    workspaceId,
    {},
    { orderBy: { seq: "asc" } },
  );
  let prevHash: string | null = null;
  let expectedSeq = 1;
  for (const row of rows) {
    const seq = row.seq as number;
    if (seq !== expectedSeq) {
      return { ok: false, brokenSeq: seq, reason: `expected seq ${expectedSeq}, got ${seq}` };
    }
    const ts = row.timestamp as Date;
    const record = auditHashRecord({
      workspaceId,
      seq,
      timestamp: ts instanceof Date ? ts.toISOString() : String(ts),
      actorType: row.actorType as string,
      actorId: (row.actorId as string | null) ?? null,
      onBehalfOf: (row.onBehalfOf as string | null) ?? null,
      action: row.action as string,
      objectType: (row.objectType as string | null) ?? null,
      objectId: (row.objectId as string | null) ?? null,
      outcome: row.outcome as string,
      reasonCode: (row.reasonCode as string | null) ?? null,
      surface: row.surface as string,
      scopesUsed: (row.scopesUsed as string | null) ?? null,
      beforeRef: (row.beforeRef as string | null) ?? null,
      afterRef: (row.afterRef as string | null) ?? null,
      requestId: (row.requestId as string | null) ?? null,
      provenanceTags: (row.provenanceTags as string | null) ?? null,
      prevHash,
    });
    if (computeAuditHash(prevHash, record) !== row.hash) {
      return { ok: false, brokenSeq: seq, reason: "hash mismatch (tampered row)" };
    }
    prevHash = row.hash as string;
    expectedSeq += 1;
  }
  return { ok: true };
}

/** Backward-compatible alias for CA3's existing tests. */
export const verifyChainProvisional = verifyChain;
