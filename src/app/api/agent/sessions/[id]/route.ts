/** GET /api/agent/sessions/:id — history + pending changes + undo depth. */
import { getAgentSession } from "@/server/services/agentService";
import { contextFromRequest, errorResponse, unauthorized } from "../../_shared";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const ctx = await contextFromRequest(req);
  if (!ctx) return unauthorized();
  try {
    const { id } = await params;
    const view = await getAgentSession(ctx, id);
    return Response.json(view);
  } catch (err) {
    return errorResponse(err);
  }
}
