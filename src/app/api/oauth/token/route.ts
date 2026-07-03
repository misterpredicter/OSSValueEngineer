/**
 * `POST /api/oauth/token` (CA9, scaffolded). Supports `authorization_code` (PKCE) and
 * `refresh_token` (rotation + reuse-detection family revoke). Accepts form-encoded or JSON. No
 * session — the code/refresh token + PKCE verifier are the proof.
 */

import { json } from "@/server/rest/respond";
import { exchangeCode, rotateRefresh } from "@/server/rest/oauth";
import { getRuntime } from "@/server/services/runtime";
import { badRequest, problemResponse } from "@/server/errors";

async function readParams(req: Request): Promise<Record<string, string>> {
  const ct = req.headers.get("content-type") ?? "";
  if (ct.includes("application/json")) {
    const body = (await req.json()) as Record<string, unknown>;
    return Object.fromEntries(Object.entries(body).map(([k, v]) => [k, String(v)]));
  }
  const text = await req.text();
  return Object.fromEntries(new URLSearchParams(text));
}

export async function POST(req: Request): Promise<Response> {
  try {
    const p = await readParams(req);
    const rt = getRuntime();
    const deps = { repo: rt.repo, clock: rt.clock, idGen: rt.idGen };
    const grant = p.grant_type;

    if (grant === "authorization_code") {
      const tokens = await exchangeCode(deps, {
        code: p.code ?? "",
        codeVerifier: p.code_verifier ?? "",
        redirectUri: p.redirect_uri ?? "",
        clientId: p.client_id ?? "",
      });
      return json(tokens, 200, { "cache-control": "no-store" });
    }
    if (grant === "refresh_token") {
      const tokens = await rotateRefresh(deps, { refreshToken: p.refresh_token ?? "", clientId: p.client_id ?? "" });
      return json(tokens, 200, { "cache-control": "no-store" });
    }
    throw badRequest("unsupported grant_type");
  } catch (err) {
    return problemResponse(err);
  }
}
