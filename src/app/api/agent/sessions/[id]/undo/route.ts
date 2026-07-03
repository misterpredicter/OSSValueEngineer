/** POST /api/agent/sessions/:id/undo — pop + run the inverse of the last applied change. */
import { undoLastChange } from "@/server/services/agentService";
import { contextFromRequest, errorResponse, unauthorized } from "../../../_shared";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const ctx = await contextFromRequest(req);
  if (!ctx) return unauthorized();
  try {
    const { id } = await params;
    const reverted = await undoLastChange(ctx, id);
    return Response.json({ reverted });
  } catch (err) {
    return errorResponse(err);
  }
}
