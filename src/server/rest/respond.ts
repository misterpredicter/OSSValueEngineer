/**
 * REST response + request helpers (CA9). Centralizes the `OpenValue-Version` header, JSON
 * bodies, and the auth-context handshake so every route file stays a thin adapter.
 */

import { buildAuthContext, type ContextDeps } from "../auth/context";
import type { AuthContext } from "../auth/types";
import { getRuntime } from "../services/runtime";
import { OPENVALUE_VERSION, unauthorized, badRequest, type Problem } from "../errors";

/** JSON response with the version header. `init.headers` merges over the defaults. */
export function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "OpenValue-Version": OPENVALUE_VERSION, ...headers },
  });
}

/** Empty 204 with the version header. */
export function noContent(): Response {
  return new Response(null, { status: 204, headers: { "OpenValue-Version": OPENVALUE_VERSION } });
}

/** Build the REST `AuthContext` or throw `unauthorized` (401). */
export async function restContext(req: Request): Promise<AuthContext> {
  const rt = getRuntime();
  const deps: ContextDeps = { repo: rt.repo, clock: rt.clock };
  const ctx = await buildAuthContext(req, "rest", deps);
  if (!ctx) throw unauthorized();
  return ctx;
}

/** Parse a JSON body, mapping malformed JSON to a 400 problem. Empty body → `{}`. */
export async function readJson(req: Request): Promise<Record<string, unknown>> {
  const text = await req.text();
  if (!text.trim()) return {};
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    throw badRequest("request body must be valid JSON");
  }
}

/** A paginated collection envelope: `{ data, nextCursor }`. */
export function collection<T>(data: T[], nextCursor: string | null): { data: T[]; nextCursor: string | null } {
  return { data, nextCursor };
}

export type { Problem };
