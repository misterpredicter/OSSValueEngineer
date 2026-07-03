/** POST /api/agent/changes/:id/approve — apply a staged ProposedChange (re-checks can()/guardrails, pushes undo). */
import { approveChange } from "@/server/services/agentService";
import { contextFromRequest, errorResponse, unauthorized } from "../../../_shared";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const ctx = await contextFromRequest(req);
  if (!ctx) return unauthorized();
  try {
    const { id } = await params;
    const change = await approveChange(ctx, id);
    return Response.json({ change });
  } catch (err) {
    return errorResponse(err);
  }
}
