/**
 * Granular API scopes (CA9, blueprint §B.6). Writes are default-off: a PAT minted with only
 * `cases:read` cannot invoke a `cases:write` tool/route. `admin:*` is the superuser wildcard the
 * dev-autologin context carries.
 *
 * Scope enforcement happens at the transport boundary BEFORE the service call (R12): the MCP
 * adapter and every mutating REST route call `requireScope()` first, so an under-scoped caller
 * gets `insufficient_scope` naming the exact missing scope and the service is never reached.
 */

import type { AuthContext } from "../auth/types";
import { insufficientScope } from "../errors";

export const SCOPES = [
  "cases:read",
  "cases:write",
  "framework:read",
  "framework:write",
  "analytics:read",
  "metrics:write",
  "export:read",
  "export:write",
  "collab:write",
  "crm:read",
  "crm:write",
  "webhooks:admin",
  "mcp:admin",
  "admin:*",
] as const;

export type Scope = (typeof SCOPES)[number];

/** True if the context's granted scopes satisfy `required` (`admin:*` satisfies everything). */
export function hasScope(ctx: AuthContext, required: string): boolean {
  const held = ctx.scopes;
  if (held.includes("admin:*")) return true;
  if (held.includes(required)) return true;
  // A `foo:*` grant satisfies any `foo:<verb>`.
  const colon = required.indexOf(":");
  if (colon !== -1) {
    const wildcard = required.slice(0, colon) + ":*";
    if (held.includes(wildcard)) return true;
  }
  return false;
}

/** Throw `insufficient_scope` (403 / MCP InvalidRequest) unless the context holds `required`. */
export function requireScope(ctx: AuthContext, required: string): void {
  if (!hasScope(ctx, required)) throw insufficientScope(required, ctx.scopes);
}
