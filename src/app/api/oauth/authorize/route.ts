/**
 * `GET /api/oauth/authorize` (CA9, scaffolded). PKCE authorization-code request. The resource
 * owner must be authenticated (session / dev-autologin) — we issue an `OAuthAuthCode` bound to
 * the PKCE challenge and 302-redirect back to `redirect_uri?code=&state=`. On error we redirect
 * with `error=` per OAuth2 rather than rendering a problem doc (unless the client is unknown).
 */

import { restContext } from "@/server/rest/respond";
import { issueAuthCode } from "@/server/rest/oauth";
import { getRuntime } from "@/server/services/runtime";
import { problemResponse, ApiError } from "@/server/errors";

export async function GET(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const q = url.searchParams;
  const clientId = q.get("client_id") ?? "";
  const redirectUri = q.get("redirect_uri") ?? "";
  const state = q.get("state") ?? "";
  const scope = q.get("scope") ?? "";
  const codeChallenge = q.get("code_challenge") ?? "";
  const method = q.get("code_challenge_method") ?? "S256";

  if (q.get("response_type") !== "code") {
    return problemResponse(new ApiError(400, "bad_request", "response_type must be code"));
  }

  try {
    const ctx = await restContext(req); // resource owner must be authenticated
    const rt = getRuntime();
    const code = await issueAuthCode(
      { repo: rt.repo, clock: rt.clock, idGen: rt.idGen },
      {
        clientId,
        userId: ctx.principal.id,
        scopes: scope.split(" ").filter(Boolean),
        codeChallenge,
        codeChallengeMethod: method,
        redirectUri,
      },
    );
    const to = new URL(redirectUri);
    to.searchParams.set("code", code);
    if (state) to.searchParams.set("state", state);
    return Response.redirect(to.toString(), 302);
  } catch (err) {
    return problemResponse(err);
  }
}
