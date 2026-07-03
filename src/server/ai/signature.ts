/**
 * Deterministic request signature (Spec 4 §10.2). A pure, order-invariant hash of the normalized
 * request shape: reordering context arrays or object keys never changes the signature, so the
 * MockProvider is a pure function of *meaning*, not of incidental ordering.
 *
 * No `Date.now()`/`Math.random()` — the signature depends only on the passed context.
 */

import { sha256 } from "@noble/hashes/sha2";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils";
import { canonicalize } from "@/lib/canonicalize";
import type { AgentIntent, ContextBundle } from "./types";

/** Stop-intent keyword extraction: normalize a user message to stable tokens. */
export function normalizeMessage(message: string): string {
  return message
    .toLowerCase()
    .replace(/[^a-z0-9%$. ]+/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .join(" ");
}

/** Hash a set of strings order-invariantly (sorted, deduped). */
function hashSet(values: string[]): string {
  const uniqueSorted = Array.from(new Set(values)).sort();
  return bytesToHex(sha256(utf8ToBytes(canonicalize(uniqueSorted)))).slice(0, 16);
}

/** Framework hash = sorted use-case ids + property tags. */
export function frameworkHash(ctx: ContextBundle): string {
  const parts = ctx.frameworkUseCases.flatMap((u) => [u.id, ...u.propertyTags]);
  return hashSet(parts);
}

/** Deal-context hash = sorted refs + normalized keywords across chunks. */
function dealContextHash(ctx: ContextBundle): string {
  const parts = ctx.dealChunks.flatMap((c) => [c.ref, ...normalizeMessage(c.text).split(" ")]);
  return hashSet(parts);
}

/** Globals hash = sorted global-input ids. */
function globalsHash(ctx: ContextBundle): string {
  return hashSet(ctx.globalInputs.map((g) => g.id));
}

/** Case-state hash = sorted current input ids + their current values. */
function caseStateHash(ctx: ContextBundle): string {
  const parts = ctx.caseInputs.map(
    (i) => `${i.calcInputId}:${i.currentValueMinor ?? i.currentValueNumber ?? ""}`,
  );
  return hashSet(parts);
}

export interface SignatureParts {
  intent: AgentIntent;
  frameworkHash: string;
  dealContextHash: string;
  globalsHash: string;
  caseStateHash: string;
  userMessageNorm: string;
}

/** The structured, order-invariant signature parts (also used for fixture prefix matching). */
export function signatureParts(intent: AgentIntent, message: string, ctx: ContextBundle): SignatureParts {
  return {
    intent,
    frameworkHash: frameworkHash(ctx),
    dealContextHash: dealContextHash(ctx),
    globalsHash: globalsHash(ctx),
    caseStateHash: caseStateHash(ctx),
    userMessageNorm: normalizeMessage(message),
  };
}

/** The full sha256 signature — the MockProvider's response key. Order-invariant by construction. */
export function requestSignature(intent: AgentIntent, message: string, ctx: ContextBundle): string {
  const parts = signatureParts(intent, message, ctx);
  return bytesToHex(sha256(utf8ToBytes(canonicalize(parts))));
}
