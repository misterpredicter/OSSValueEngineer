/**
 * Server-side context helper for the internal (authed) UI routes (CA5). Server Components do not
 * receive a `Request`, so this reconstructs the credential-carrying headers via `next/headers`
 * and hands them to CA2's `buildAuthContext` — the ONE place a request becomes an `AuthContext`.
 * Nothing here re-derives identity; forged-header immunity is preserved because only the opaque
 * cookie / Authorization header is forwarded, exactly as CA2 expects.
 *
 * In the offline demo, `OPENVALUE_DEV_AUTOLOGIN=1` means an unauthenticated request still resolves
 * to the seed admin (handled inside `buildAuthContext`).
 */

import { headers } from "next/headers";
import { buildAuthContext } from "@/server/auth/context";
import { createDefaultTenantRepo } from "@/server/db/tenantRepo";
import { systemClock } from "@/lib/clock";
import type { AuthContext } from "@/server/auth/types";

export async function getInternalContext(): Promise<AuthContext | null> {
  const h = await headers();
  const forwarded = new Headers();
  const cookie = h.get("cookie");
  const authz = h.get("authorization");
  if (cookie) forwarded.set("cookie", cookie);
  if (authz) forwarded.set("authorization", authz);
  const req = new Request("http://internal.local/", { headers: forwarded });
  try {
    return await buildAuthContext(req, "ui", { repo: createDefaultTenantRepo(), clock: systemClock });
  } catch {
    return null;
  }
}

export const AI_KEYED = Boolean(process.env.ANTHROPIC_API_KEY);
