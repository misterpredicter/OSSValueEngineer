/**
 * Server-only helper: resolve the current request to an `AuthContext` for the realization pages
 * and server actions. Mirrors CA9's transport adapters — it builds a context via CA2's
 * `buildAuthContext` (bearer / session cookie / dev-autologin) and never trusts client-supplied
 * identity. Not a client module (imports `next/headers`).
 */

import { headers, cookies } from "next/headers";
import { buildAuthContext } from "@/server/auth/context";
import { getRuntime } from "@/server/services/runtime";
import type { AuthContext } from "@/server/auth/types";

/** Build the UI AuthContext from the incoming request, or null if the caller is anonymous. */
export async function getUiContext(): Promise<AuthContext | null> {
  const h = await headers();
  const c = await cookies();
  const cookieHeader = c
    .getAll()
    .map((x) => `${x.name}=${x.value}`)
    .join("; ");
  const req = new Request("http://internal/realization", {
    headers: {
      authorization: h.get("authorization") ?? "",
      cookie: cookieHeader,
    },
  });
  const rt = getRuntime();
  return buildAuthContext(req, "ui", { repo: rt.repo, clock: rt.clock });
}
