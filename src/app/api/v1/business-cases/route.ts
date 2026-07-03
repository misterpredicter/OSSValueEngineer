/**
 * `/api/v1/business-cases` (CA9). GET = cursor-paginated list (`cases:read`); POST = create with
 * `Idempotency-Key` replay (`cases:write`). Scope is enforced BEFORE the service call.
 */

import { restContext, json, readJson } from "@/server/rest/respond";
import { requireScope } from "@/server/rest/scopes";
import { paginate, parseLimit } from "@/server/rest/pagination";
import { withIdempotency } from "@/server/rest/idempotency";
import { createBusinessCase } from "@/server/services";
import { getRuntime } from "@/server/services/runtime";
import { problemResponse } from "@/server/errors";
import { can } from "@/server/auth/types";
import { ForbiddenError } from "@/server/services/errors";

export async function GET(req: Request): Promise<Response> {
  try {
    const ctx = await restContext(req);
    requireScope(ctx, "cases:read");
    if (!can(ctx, "view")) throw new ForbiddenError("view", "BusinessCase");
    const url = new URL(req.url);
    const page = await paginate(getRuntime().repo, "BusinessCase", ctx.workspaceId, {
      limit: parseLimit(url.searchParams.get("limit")),
      cursor: url.searchParams.get("cursor"),
      sortField: "updatedAt",
    });
    return json({ data: page.items, nextCursor: page.nextCursor });
  } catch (err) {
    return problemResponse(err);
  }
}

export async function POST(req: Request): Promise<Response> {
  try {
    const ctx = await restContext(req);
    requireScope(ctx, "cases:write");
    const body = await readJson(req);
    const rt = getRuntime();
    const outcome = await withIdempotency(
      rt.repo,
      { workspaceId: ctx.workspaceId, route: "POST /business-cases", key: req.headers.get("idempotency-key"), idGen: rt.idGen },
      async () => {
        const result = await createBusinessCase(ctx, body as never);
        return { statusCode: 201, body: result };
      },
    );
    return json(outcome.body, outcome.statusCode, outcome.replayed ? { "Idempotency-Replayed": "true" } : {});
  } catch (err) {
    return problemResponse(err);
  }
}
