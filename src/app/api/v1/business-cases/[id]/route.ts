/**
 * `GET /api/v1/business-cases/{id}` (CA9, `cases:read`). Cross-tenant id → 404 (no oracle).
 */

import { restContext, json } from "@/server/rest/respond";
import { requireScope } from "@/server/rest/scopes";
import { getBusinessCase } from "@/server/services";
import { NotFoundError } from "@/server/services/errors";
import { problemResponse } from "@/server/errors";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  try {
    const ctx = await restContext(req);
    requireScope(ctx, "cases:read");
    const { id } = await params;
    const bc = await getBusinessCase(ctx, id);
    if (!bc) throw new NotFoundError("BusinessCase", id);
    return json(bc);
  } catch (err) {
    return problemResponse(err);
  }
}
