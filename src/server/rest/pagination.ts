/**
 * Cursor (keyset) pagination for the REST surface (CA9). The blueprint mandates a STABLE order
 * of `updatedAt desc, id desc` with an opaque `?cursor=&limit=1..100` (default 25). Keyset
 * pagination — as opposed to offset — is stable under concurrent inserts: a row inserted after
 * the client read page 1 never shifts an item across the page boundary, because the cursor pins
 * the exact `(sortValue, id)` the next page must start strictly after.
 *
 * The cursor is an opaque base64url of `${sortValueISO}|${id}`; clients must treat it as
 * meaningless. Decoding a malformed cursor is a client error (400), never a silent reset.
 */

import type { TenantRepo } from "../db/tenantRepo";
import { badRequest } from "../errors";

export const DEFAULT_LIMIT = 25;
export const MAX_LIMIT = 100;

export interface PageResult<T> {
  items: T[];
  /** Opaque cursor to fetch the next page, or null when the last page was returned. */
  nextCursor: string | null;
}

interface Cursor {
  sort: string; // ISO string of the sort field (or the raw string value)
  id: string;
}

function b64urlEncode(s: string): string {
  return Buffer.from(s, "utf8").toString("base64url");
}
function b64urlDecode(s: string): string {
  return Buffer.from(s, "base64url").toString("utf8");
}

export function encodeCursor(sortValue: Date | string, id: string): string {
  const sort = sortValue instanceof Date ? sortValue.toISOString() : String(sortValue);
  return b64urlEncode(`${sort}|${id}`);
}

export function decodeCursor(raw: string): Cursor {
  let decoded: string;
  try {
    decoded = b64urlDecode(raw);
  } catch {
    throw badRequest("invalid cursor");
  }
  const sep = decoded.lastIndexOf("|");
  if (sep === -1) throw badRequest("invalid cursor");
  return { sort: decoded.slice(0, sep), id: decoded.slice(sep + 1) };
}

/** Clamp a raw `limit` query param into `[1, MAX_LIMIT]`, defaulting when absent/NaN. */
export function parseLimit(raw: string | null | undefined): number {
  if (raw == null || raw === "") return DEFAULT_LIMIT;
  const n = Number(raw);
  if (!Number.isFinite(n)) throw badRequest("limit must be a number");
  if (n < 1 || n > MAX_LIMIT) throw badRequest(`limit must be between 1 and ${MAX_LIMIT}`);
  return Math.floor(n);
}

export interface PaginateOptions {
  limit?: number;
  cursor?: string | null;
  where?: Record<string, unknown>;
  /** Sort field name (must be a comparable column). Defaults to `updatedAt`. */
  sortField?: string;
}

/** Minimal shape every paginated row must expose so the cursor can be built. */
type Sortable = { id: string } & Record<string, unknown>;

/**
 * Fetch one keyset page from a tenant-scoped model, ordered `sortField desc, id desc`. Fetches
 * `limit + 1` rows to detect whether a further page exists without a second COUNT query.
 */
export async function paginate<T extends Sortable>(
  repo: TenantRepo,
  model: string,
  workspaceId: string,
  opts: PaginateOptions = {},
): Promise<PageResult<T>> {
  const limit = opts.limit ?? DEFAULT_LIMIT;
  const sortField = opts.sortField ?? "updatedAt";
  const where: Record<string, unknown> = { ...(opts.where ?? {}) };

  if (opts.cursor) {
    const { sort, id } = decodeCursor(opts.cursor);
    // Keyset predicate for descending order: strictly "after" (sort, id).
    // (sortField < sort) OR (sortField = sort AND id < id)
    const sortVal: unknown = looksIso(sort) ? new Date(sort) : sort;
    where.OR = [
      { [sortField]: { lt: sortVal } },
      { [sortField]: sortVal, id: { lt: id } },
    ];
  }

  const rows = await repo.findMany<T>(model, workspaceId, where, {
    orderBy: [{ [sortField]: "desc" }, { id: "desc" }],
    take: limit + 1,
  });

  const hasMore = rows.length > limit;
  const items = hasMore ? rows.slice(0, limit) : rows;
  const last = items[items.length - 1];
  const nextCursor =
    hasMore && last ? encodeCursor(last[sortField] as Date | string, last.id) : null;
  return { items, nextCursor };
}

function looksIso(s: string): boolean {
  return /^\d{4}-\d{2}-\d{2}T/.test(s);
}
