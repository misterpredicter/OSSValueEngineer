/**
 * `GET /api/v1/scenarios/{id}/value-summary` (CA9, `cases:read`).
 */

import { restContext, json } from "@/server/rest/respond";
import { requireScope } from "@/server/rest/scopes";
import { getValueSummary } from "@/server/services";
import { NotFoundError } from "@/server/services/errors";
import { problemResponse } from "@/server/errors";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  try {
    const ctx = await restContext(req);
    requireScope(ctx, "cases:read");
    const { id } = await params;
    const vs = await getValueSummary(ctx, id);
    if (!vs) throw new NotFoundError("ValueSummary", id);
    return json(vs);
  } catch (err) {
    return problemResponse(err);
  }
}
