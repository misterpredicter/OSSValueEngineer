/**
 * `POST /api/v1/business-cases/{id}/export` (CA9, `export:write`). Body `{format:"json"|"csv"|"md"}`.
 * Returns the export payload as its native content-type. Idempotency-Key replayable.
 */

import { restContext, readJson } from "@/server/rest/respond";
import { requireScope } from "@/server/rest/scopes";
import { exportBusinessCase, type ExportFormat } from "@/server/services/exportService";
import { problemResponse, OPENVALUE_VERSION } from "@/server/errors";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  try {
    const ctx = await restContext(req);
    requireScope(ctx, "export:write");
    const { id } = await params;
    const body = await readJson(req);
    const format = (body.format as ExportFormat) ?? "json";
    const result = await exportBusinessCase(ctx, { businessCaseId: id, format });
    return new Response(result.body, {
      status: 200,
      headers: {
        "content-type": result.contentType,
        "content-disposition": `attachment; filename="${result.filename}"`,
        "OpenValue-Version": OPENVALUE_VERSION,
      },
    });
  } catch (err) {
    return problemResponse(err);
  }
}
