/** POST /api/agent/sessions — start or resume the VE-agent session for a case (acquires the v1 lock). */
import { startAgentSession } from "@/server/services/agentService";
import { contextFromRequest, errorResponse, unauthorized } from "../_shared";

export async function POST(req: Request): Promise<Response> {
  const ctx = await contextFromRequest(req);
  if (!ctx) return unauthorized();
  try {
    const body = (await req.json().catch(() => ({}))) as { businessCaseId?: string };
    const session = await startAgentSession(ctx, { businessCaseId: body.businessCaseId ?? "" });
    return Response.json({ session }, { status: 201 });
  } catch (err) {
    return errorResponse(err);
  }
}
