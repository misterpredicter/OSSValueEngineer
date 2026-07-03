/**
 * `POST /api/v1/business-cases/{id}/export/slides` (CA9). Explicitly stubbed (C12): always
 * `{status:"stubbed"}`, never generates a deck in MVP.
 */

import { restContext, json } from "@/server/rest/respond";
import { requireScope } from "@/server/rest/scopes";
import { problemResponse } from "@/server/errors";

export async function POST(req: Request): Promise<Response> {
  try {
    const ctx = await restContext(req);
    requireScope(ctx, "export:write");
    return json({ status: "stubbed" });
  } catch (err) {
    return problemResponse(err);
  }
}
