/**
 * `GET /api/share/{token}/present` (CA9) — the redacted external present DTO. NO org session; the
 * token is the proof. The payload is stripped of financial + pii fields and NEVER contains
 * `guardrailFlag` or internal notes, even when the case is out of its ROI guardrail (R6).
 * Unknown/revoked/expired token → 404 (no existence oracle).
 *
 * When the link has `requireEmailVerify=true`, the caller must first complete `POST /verify`,
 * which sets the `ov_share_verify` cookie; that cookie's value is passed to the service as the
 * verification proof. Missing/invalid proof → 401.
 */

import { presentShare } from "@/server/services/shareService";
import { json } from "@/server/rest/respond";
import { NotFoundError } from "@/server/services/errors";
import { problemResponse } from "@/server/errors";
import { SHARE_VERIFY_COOKIE, readCookie } from "@/server/rest/shareCookie";

export async function GET(req: Request, { params }: { params: Promise<{ token: string }> }): Promise<Response> {
  try {
    const { token } = await params;
    const verificationProof = readCookie(req, SHARE_VERIFY_COOKIE);
    const dto = await presentShare(token, { verificationProof });
    if (!dto) throw new NotFoundError("SharedLink");
    return json(dto);
  } catch (err) {
    return problemResponse(err);
  }
}
