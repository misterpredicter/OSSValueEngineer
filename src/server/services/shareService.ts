/**
 * shareService (CA9) — the external, token-scoped share surface. Two operations, both keyed by
 * the opaque `SharedLink.token` (possession of the token IS the tenancy proof; no session):
 *
 *   - `verifyShareEmail(token, email)` — the email-verification STUB. Marks/creates a verified
 *     `ExternalCollaborator` and records a `ShareVisit`. In MVP there is no real email round-trip;
 *     the endpoint accepts the address and treats it as verified so the golden-path share step
 *     runs offline. Returns the case id the caller may now present.
 *
 *   - `presentShare(token)` — builds the REDACTED external DTO via a guest `AuthContext` (CA2
 *     `buildGuestContext`) and the CA2 redaction serializer. Financial AND pii classes are
 *     stripped, and `guardrailFlag`/internal notes NEVER appear — even when the case is out of
 *     its ROI guardrail (blueprint R6 / CA9 acceptance). Deny-by-default: unknown/revoked/expired
 *     links return null (the route maps that to 404, no existence oracle).
 */

import { buildGuestContext } from "../auth/context";
import { redactForContext } from "../auth/redact";
import { getRuntime } from "./runtime";
import { NotFoundError, ValidationError } from "./errors";
import { unauthorized } from "../errors";

interface SharedLinkRow {
  id: string;
  workspaceId: string;
  businessCaseId: string;
  token: string;
  scope: string;
  requireEmailVerify: boolean;
  revokedAt: Date | null;
  expiresAt: Date | null;
}

interface BusinessCaseRow {
  id: string;
  name: string;
  currency: string;
  contractLengthMonths: number;
  lifecycle: string;
}
interface ScenarioRow {
  id: string;
  businessCaseId: string;
  name: string;
  kind: string;
  isRealization: boolean;
}
interface CardRow {
  id: string;
  scenarioId: string;
  name: string;
  description: string | null;
  valueCategory: string | null;
  order: number;
}

async function resolveLink(token: string, nowMs: number): Promise<SharedLinkRow | null> {
  const repo = getRuntime().repo;
  const link = await repo.findFirstChild<SharedLinkRow>("SharedLink", { token });
  if (!link || link.revokedAt) return null;
  if (link.expiresAt && link.expiresAt.getTime() <= nowMs) return null;
  return link;
}

/**
 * Is `proof` a valid bearer proof of email verification for `linkId`? True only when it resolves
 * to a verified `ExternalCollaborator` bound to this exact link (so a proof minted for another
 * link cannot be replayed here). An absent/blank proof is never valid.
 */
async function isVerifiedForLink(linkId: string, proof: string | null | undefined): Promise<boolean> {
  const id = proof?.trim();
  if (!id) return false;
  const collab = await getRuntime().repo.findFirstChild<{ sharedLinkId: string; verified: boolean }>(
    "ExternalCollaborator",
    { id },
  );
  return !!collab && collab.sharedLinkId === linkId && collab.verified === true;
}

export interface VerifyShareResult {
  businessCaseId: string;
  verified: true;
  collaboratorId: string;
}

/** Email-verification stub. Idempotent per (link,email): re-verifying returns the same row. */
export async function verifyShareEmail(token: string, email: string): Promise<VerifyShareResult> {
  const rt = getRuntime();
  const link = await resolveLink(token, rt.clock.now());
  if (!link) throw new NotFoundError("SharedLink");

  const normalized = email.trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(normalized)) {
    // Validation surfaced as a domain error → 422 at the boundary.
    throw new ValidationError("a valid email is required to verify");
  }

  let collab = await rt.repo.findFirstChild<{ id: string; verified: boolean }>("ExternalCollaborator", {
    sharedLinkId: link.id,
    email: normalized,
  });
  if (!collab) {
    collab = await rt.repo.createChild<{ id: string; verified: boolean }>("ExternalCollaborator", {
      id: rt.idGen.next(),
      workspaceId: link.workspaceId,
      sharedLinkId: link.id,
      email: normalized,
      verified: true,
      role: link.scope === "comment" ? "commenter" : "viewer",
    });
  } else if (!collab.verified) {
    await rt.repo.updateChild("ExternalCollaborator", { id: collab.id }, { verified: true });
  }

  await rt.repo.createChild("ShareVisit", {
    id: rt.idGen.next(),
    sharedLinkId: link.id,
    verifiedEmail: normalized,
    verifiedAt: rt.clock.date(),
  });

  return { businessCaseId: link.businessCaseId, verified: true, collaboratorId: collab.id };
}

/** The external DTO — deliberately a curated, non-sensitive projection of the case. */
export interface PresentDto {
  businessCase: { id: string; name: string; currency: string; contractLengthMonths: number; status: string };
  scenarios: Array<{ id: string; name: string; kind: string; isRealization: boolean }>;
  cards: Array<{ id: string; scenarioId: string; name: string; description: string | null; category: string | null }>;
  presentedAt: string;
}

/** Options for `presentShare`. `verificationProof` is the collaborator id minted by `verifyShareEmail`. */
export interface PresentShareOpts {
  /** Bearer proof of a completed email verification (an `ExternalCollaborator.id`), typically
   *  carried in the `ov_share_verify` cookie set by `POST /verify`. Ignored when the link does
   *  not require verification. */
  verificationProof?: string | null;
}

/**
 * Build the redacted external present payload for a share token, or null if the link is not
 * presentable (unknown/revoked/expired → the route maps null to 404). Runs the whole projection
 * through the guest redactor so any stray financial/pii field is stripped defensively.
 *
 * When the link has `requireEmailVerify=true`, a valid `verificationProof` (a verified
 * `ExternalCollaborator` for THIS link, established via `POST /verify`) is required; otherwise it
 * throws `unauthorized` (401). The financial/PII redaction is applied regardless of the flag.
 */
export async function presentShare(token: string, opts: PresentShareOpts = {}): Promise<PresentDto | null> {
  const rt = getRuntime();
  const nowMs = rt.clock.now();
  const guest = await buildGuestContext(rt.repo, token, nowMs);
  if (!guest) return null;
  const link = await resolveLink(token, nowMs);
  if (!link) return null;

  // Enforce email verification when the link demands it. The flag was previously set-but-ignored
  // (a misleading no-op); now /present is gated behind the /verify email-stub flow.
  if (link.requireEmailVerify && !(await isVerifiedForLink(link.id, opts.verificationProof))) {
    throw unauthorized("email verification required for this shared link");
  }

  const bc = await rt.repo.findById<BusinessCaseRow>("BusinessCase", link.workspaceId, link.businessCaseId);
  if (!bc) return null;

  const scenarios = await rt.repo.findMany<ScenarioRow>(
    "Scenario",
    link.workspaceId,
    { businessCaseId: bc.id },
    { orderBy: [{ id: "asc" }] },
  );
  const scenarioIds = scenarios.map((s) => s.id);
  const cards = scenarioIds.length
    ? await rt.repo.findManyChild<CardRow>("UseCaseCard", { scenarioId: { in: scenarioIds } }, { orderBy: [{ order: "asc" }, { id: "asc" }] })
    : [];

  const dto: PresentDto = {
    businessCase: {
      id: bc.id,
      name: bc.name,
      currency: bc.currency,
      contractLengthMonths: bc.contractLengthMonths,
      status: bc.lifecycle,
    },
    scenarios: scenarios.map((s) => ({ id: s.id, name: s.name, kind: s.kind, isRealization: s.isRealization })),
    cards: cards.map((c) => ({ id: c.id, scenarioId: c.scenarioId, name: c.name, description: c.description, category: c.valueCategory })),
    presentedAt: rt.clock.date().toISOString(),
  };

  // Defense in depth: strip any financial/pii-named field the curated shape might carry.
  return redactForContext(guest, dto, { redactClasses: ["financial", "pii"] });
}
