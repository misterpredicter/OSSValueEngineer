/**
 * `/api/v1/scenarios/{id}/measurements` (CA9). GET lists measurements for a `calcInputId` query
 * (`cases:read`); POST records one (`metrics:write`, Idempotency-Key replayable). Measurements are
 * keyed by calc input; the scenario id in the path scopes the UI navigation.
 */

import { restContext, json, readJson } from "@/server/rest/respond";
import { requireScope } from "@/server/rest/scopes";
import { withIdempotency } from "@/server/rest/idempotency";
import { listMeasurements, recordMeasurement } from "@/server/services";
import { getRuntime } from "@/server/services/runtime";
import { badRequest, problemResponse } from "@/server/errors";

export async function GET(req: Request): Promise<Response> {
  try {
    const ctx = await restContext(req);
    requireScope(ctx, "cases:read");
    const calcInputId = new URL(req.url).searchParams.get("calcInputId");
    if (!calcInputId) throw badRequest("calcInputId query param is required");
    return json({ data: await listMeasurements(ctx, calcInputId) });
  } catch (err) {
    return problemResponse(err);
  }
}

export async function POST(req: Request): Promise<Response> {
  try {
    const ctx = await restContext(req);
    requireScope(ctx, "metrics:write");
    const body = await readJson(req);
    const rt = getRuntime();
    const outcome = await withIdempotency(
      rt.repo,
      { workspaceId: ctx.workspaceId, route: "POST /scenarios/measurements", key: req.headers.get("idempotency-key"), idGen: rt.idGen },
      async () => ({ statusCode: 201, body: await recordMeasurement(ctx, body as never) }),
    );
    return json(outcome.body, outcome.statusCode, outcome.replayed ? { "Idempotency-Replayed": "true" } : {});
  } catch (err) {
    return problemResponse(err);
  }
}
