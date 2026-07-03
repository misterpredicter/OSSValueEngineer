/** POST /api/agent/sessions/:id/messages — send a user message → assistant reply + staged approval cards. */
import { sendAgentMessage } from "@/server/services/agentService";
import { contextFromRequest, errorResponse, unauthorized } from "../../../_shared";
import type { AgentIntent } from "@/server/ai/types";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const ctx = await contextFromRequest(req);
  if (!ctx) return unauthorized();
  try {
    const { id } = await params;
    const body = (await req.json().catch(() => ({}))) as { message?: string; intent?: AgentIntent };
    const result = await sendAgentMessage(ctx, {
      sessionId: id,
      message: body.message ?? "",
      intent: body.intent ?? "explain",
    });
    return Response.json(result);
  } catch (err) {
    return errorResponse(err);
  }
}
