/**
 * `POST /api/share/{token}/verify` (CA9) — external email-verification stub. Body `{email}`.
 * No session; the share token is the proof. Unknown/expired token → 404 (no oracle).
 */

import { verifyShareEmail } from "@/server/services/shareService";
import { json } from "@/server/rest/respond";
import { badRequest, problemResponse } from "@/server/errors";
import { shareVerifyCookie } from "@/server/rest/shareCookie";

export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }): Promise<Response> {
  try {
    const { token } = await params;
    let body: Record<string, unknown> = {};
    try {
      const text = await req.text();
      if (text.trim()) body = JSON.parse(text);
    } catch {
      throw badRequest("body must be valid JSON");
    }
    const email = typeof body.email === "string" ? body.email : "";
    if (!email) throw badRequest("email is required");
    const result = await verifyShareEmail(token, email);
    // Set the bearer-proof cookie so a subsequent /present call satisfies requireEmailVerify.
    return json(result, 200, { "Set-Cookie": shareVerifyCookie(result.collaboratorId) });
  } catch (err) {
    return problemResponse(err);
  }
}
