/**
 * `GET /api/v1/openapi.json` (CA9) — the OpenAPI 3.1 document generated from the typed route
 * registry. Public (no auth) so tooling can discover the surface.
 */

import { buildOpenApiDocument } from "@/server/rest/openapi";
import { json } from "@/server/rest/respond";
import { problemResponse } from "@/server/errors";

export async function GET(): Promise<Response> {
  try {
    return json(buildOpenApiDocument());
  } catch (err) {
    return problemResponse(err);
  }
}
