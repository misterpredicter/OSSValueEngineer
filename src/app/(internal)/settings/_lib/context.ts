/**
 * Server-only helper: resolve the current request to an `AuthContext` for the settings pages.
 * Reuses CA2's `buildAuthContext` (bearer → session cookie → dev-autologin) by reconstructing a
 * `Request` from the incoming RSC headers. Never derives identity from anything but the credential.
 * Files under `_lib` are private to the route group (leading underscore = not routed).
 */

import { headers } from "next/headers";
import { buildAuthContext } from "@/server/auth/context";
import { createDefaultTenantRepo } from "@/server/db/tenantRepo";
import { systemClock } from "@/lib/clock";
import type { AuthContext } from "@/server/auth/types";

export async function settingsContext(): Promise<AuthContext | null> {
  const h = await headers();
  const req = new Request("http://internal.local/settings", { headers: h as unknown as HeadersInit });
  return buildAuthContext(req, "ui", { repo: createDefaultTenantRepo(), clock: systemClock });
}
