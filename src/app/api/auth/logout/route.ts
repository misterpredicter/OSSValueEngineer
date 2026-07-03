/**
 * Logout endpoint (CA2). Revokes the current session server-side and clears the cookie. Revocation
 * is authoritative: the session row stops resolving immediately for every transport.
 */

import { getRuntime } from "@/server/services/runtime";
import { SESSION_COOKIE, resolveSession, revokeSession } from "@/server/auth/sessions";

function readCookie(header: string | null, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const eq = part.indexOf("=");
    if (eq === -1) continue;
    if (part.slice(0, eq).trim() === name) return decodeURIComponent(part.slice(eq + 1).trim());
  }
  return null;
}

export async function POST(req: Request): Promise<Response> {
  const rt = getRuntime();
  const cookie = readCookie(req.headers.get("cookie"), SESSION_COOKIE);
  if (cookie) {
    const session = await resolveSession(rt.repo, cookie);
    if (session) await revokeSession(rt.repo, session.id, rt.clock.date());
  }
  const res = Response.json({ ok: true });
  res.headers.append("Set-Cookie", `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
  return res;
}
