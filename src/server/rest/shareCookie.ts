/**
 * Share verification cookie (CA9). `POST /api/share/{token}/verify` sets this cookie to the
 * verified `ExternalCollaborator.id`; `GET /api/share/{token}/present` reads it and passes the
 * value to `presentShare` as the verification proof for links with `requireEmailVerify=true`.
 *
 * The value is an unguessable, server-minted collaborator id, and the service re-checks that it
 * is a verified collaborator bound to the presented link — so the cookie is a bearer proof that
 * cannot be forged or replayed across links. HttpOnly + SameSite=Lax + Secure; the value is not
 * itself sensitive (no PII/secret), only a reference.
 */

export const SHARE_VERIFY_COOKIE = "ov_share_verify";

/** Read a single cookie value from a request's `Cookie` header, or null if absent. */
export function readCookie(req: Request, name: string): string | null {
  const header = req.headers.get("cookie");
  if (!header) return null;
  for (const part of header.split(";")) {
    const eq = part.indexOf("=");
    if (eq === -1) continue;
    if (part.slice(0, eq).trim() === name) {
      return decodeURIComponent(part.slice(eq + 1).trim());
    }
  }
  return null;
}

/** Serialize the Set-Cookie header value that establishes the share verification cookie. */
export function shareVerifyCookie(value: string): string {
  return `${SHARE_VERIFY_COOKIE}=${encodeURIComponent(value)}; Path=/api/share; HttpOnly; SameSite=Lax; Secure`;
}
