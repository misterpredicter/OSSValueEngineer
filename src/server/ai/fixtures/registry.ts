/**
 * Layer-1 fixture registry (Spec 4 §10.2). A checked-in map of `signature → AgentPlan` (and a
 * looser `intent:frameworkHash → prefix` fallback) for the seed Northwind scenarios, so the
 * scripted demo and golden evals produce known-good, human-quality output.
 *
 * It ships EMPTY: the deterministic algorithmic generator (mockProvider.ts, Layer 2) already
 * produces valid, sourced plans for every request, so the app + tests are fully offline without
 * any fixtures. CA12 (Northwind seed) adds entries here once the seed's canonical signatures are
 * fixed — at which point `mockFixtureLookup` starts returning them. Adding a fixture never
 * changes algorithmic behavior for other requests.
 */

import type { AgentPlan } from "../types";

export interface FixtureEntry {
  /** Exact request signature (preferred match). */
  signature?: string;
  /** Fallback coarse key: `${intent}:${frameworkHash}` for prefix matching. */
  coarseKey?: string;
  plan: AgentPlan;
}

/** Registered fixtures. Empty by default (see file header). */
export const MOCK_FIXTURES: FixtureEntry[] = [];

/**
 * Look up a canned plan. Exact-signature match wins; else the first fixture whose `coarseKey`
 * matches `intent:frameworkHash`. Deterministic (array order is the tie-break).
 */
export function mockFixtureLookup(signature: string, coarseKey: string): AgentPlan | null {
  const exact = MOCK_FIXTURES.find((f) => f.signature === signature);
  if (exact) return exact.plan;
  const coarse = MOCK_FIXTURES.find((f) => f.coarseKey === coarseKey);
  return coarse ? coarse.plan : null;
}
