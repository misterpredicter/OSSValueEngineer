/**
 * Local login endpoint (CA2). Verifies scrypt password + the MFA gate (TOTP / recovery code) via
 * `LocalIdentityProvider`, and on success issues a revocable session cookie. The tenant is resolved
 * from the posted workspace slug, NOT trusted as an id from the client — the credential + slug
 * together identify the account; identity for downstream requests comes only from the session row.
 *
 * Dev note: with `OPENVALUE_DEV_AUTOLOGIN=1` the app auto-authenticates as the seed admin in
 * `buildAuthContext`, so the demo boots without visiting this route.
 */

import { getRuntime } from "@/server/services/runtime";
import { authenticate } from "@/server/auth/localIdentityProvider";
import { SESSION_COOKIE } from "@/server/auth/sessions";

interface LoginBody {
  workspaceSlug?: string;
  email?: string;
  password?: string;
  totp?: string;
  recoveryCode?: string;
}

export async function POST(req: Request): Promise<Response> {
  const rt = getRuntime();
  let body: LoginBody;
  const contentType = req.headers.get("content-type") ?? "";
  try {
    if (contentType.includes("application/json")) {
      body = (await req.json()) as LoginBody;
    } else {
      const form = await req.formData();
      body = {
        workspaceSlug: form.get("workspaceSlug")?.toString(),
        email: form.get("email")?.toString(),
        password: form.get("password")?.toString(),
        totp: form.get("totp")?.toString() || undefined,
        recoveryCode: form.get("recoveryCode")?.toString() || undefined,
      };
    }
  } catch {
    return Response.json({ error: "invalid request body" }, { status: 400 });
  }
  if (!body.workspaceSlug || !body.email || !body.password) {
    return Response.json({ error: "workspaceSlug, email and password are required" }, { status: 400 });
  }

  const ws = await rt.repo.findFirstChild<{ id: string }>("Workspace", { slug: body.workspaceSlug });
  if (!ws) {
    // Do not reveal whether the workspace exists — same shape as bad credentials.
    return Response.json({ error: "invalid credentials" }, { status: 401 });
  }

  const outcome = await authenticate(
    rt.repo,
    {
      workspaceId: ws.id,
      email: body.email,
      password: body.password,
      totp: body.totp,
      recoveryCode: body.recoveryCode,
    },
    { clock: rt.clock, idGen: rt.idGen },
  );

  switch (outcome.status) {
    case "ok": {
      const res = Response.json({ ok: true, userId: outcome.user.id });
      res.headers.append(
        "Set-Cookie",
        `${SESSION_COOKIE}=${encodeURIComponent(outcome.cookie)}; Path=/; HttpOnly; SameSite=Lax`,
      );
      return res;
    }
    case "mfa_required":
      return Response.json({ error: "mfa_required" }, { status: 401 });
    case "suspended":
      return Response.json({ error: "account suspended" }, { status: 403 });
    default:
      return Response.json({ error: "invalid credentials" }, { status: 401 });
  }
}
