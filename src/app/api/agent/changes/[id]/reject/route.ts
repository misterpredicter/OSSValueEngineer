/** POST /api/agent/changes/:id/reject — discard a staged ProposedChange (nothing persists). */
import { rejectChange } from "@/server/services/agentService";
import { contextFromRequest, errorResponse, unauthorized } from "../../../_shared";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const ctx = await contextFromRequest(req);
  if (!ctx) return unauthorized();
  try {
    const { id } = await params;
    const change = await rejectChange(ctx, id);
    return Response.json({ change });
  } catch (err) {
    return errorResponse(err);
  }
}
