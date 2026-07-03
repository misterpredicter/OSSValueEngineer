/**
 * Idempotency-Key handling for REST mutations (CA9). The `IdempotencyKey` table stores the
 * first response (status + body) keyed by `(workspaceId, route, key)`. A replay with the same
 * key returns the STORED response byte-for-byte and never re-runs the mutation, so a client
 * retry after a dropped connection can't create a duplicate row.
 *
 * Contract: the caller wraps its mutation in `withIdempotency`. On a cache hit it gets the
 * stored `{statusCode, body}`; on a miss it runs `produce()` and we persist the outcome under
 * the unique key (a concurrent double-submit loses the insert race and is served the winner's
 * stored response).
 */

import type { TenantRepo } from "../db/tenantRepo";

export interface IdempotentOutcome {
  statusCode: number;
  body: unknown;
  replayed: boolean;
}

interface IdemRow {
  id: string;
  responseJson: unknown;
  statusCode: number;
}

/**
 * Run `produce` at most once per `(workspaceId, route, key)`. When `key` is absent the mutation
 * runs normally with no persistence (idempotency is opt-in per the `Idempotency-Key` header).
 */
export async function withIdempotency(
  repo: TenantRepo,
  args: { workspaceId: string; route: string; key: string | null; idGen: { next(): string } },
  produce: () => Promise<{ statusCode: number; body: unknown }>,
): Promise<IdempotentOutcome> {
  if (!args.key) {
    const out = await produce();
    return { ...out, replayed: false };
  }

  const existing = await repo.findFirstChild<IdemRow>("IdempotencyKey", {
    workspaceId: args.workspaceId,
    route: args.route,
    key: args.key,
  });
  if (existing) {
    return { statusCode: existing.statusCode, body: existing.responseJson, replayed: true };
  }

  const out = await produce();

  // Persist the outcome. A concurrent request may have inserted first — that unique-constraint
  // violation means the other request won; serve its stored response instead of erroring.
  try {
    await repo.create("IdempotencyKey", args.workspaceId, {
      id: args.idGen.next(),
      route: args.route,
      key: args.key,
      responseJson: out.body as object,
      statusCode: out.statusCode,
    });
  } catch {
    const winner = await repo.findFirstChild<IdemRow>("IdempotencyKey", {
      workspaceId: args.workspaceId,
      route: args.route,
      key: args.key,
    });
    if (winner) return { statusCode: winner.statusCode, body: winner.responseJson, replayed: true };
    // Genuinely unexpected: fall through with the freshly produced result.
  }

  return { ...out, replayed: false };
}
