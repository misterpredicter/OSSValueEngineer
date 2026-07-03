/**
 * `/api/mcp` (CA9) — the MCP endpoint over streamable HTTP (JSON-RPC). POST accepts a single
 * JSON-RPC request (or a batch) and returns the response(s). Auth = PAT bearer, or local no-auth
 * dev mode when `OPENVALUE_DEV_AUTOLOGIN=1` (handled inside `buildAuthContext`). Per-tool scope is
 * enforced inside `handleJsonRpc` BEFORE any service call.
 */

import { buildAuthContext, type ContextDeps } from "@/server/auth/context";
import { getRuntime } from "@/server/services/runtime";
import { handleJsonRpc, type JsonRpcRequest } from "@/server/mcp/server";
import { OPENVALUE_VERSION } from "@/server/errors";

function mcpJson(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "OpenValue-Version": OPENVALUE_VERSION },
  });
}

export async function POST(req: Request): Promise<Response> {
  const rt = getRuntime();
  const deps: ContextDeps = { repo: rt.repo, clock: rt.clock };
  const ctx = await buildAuthContext(req, "mcp", deps);
  if (!ctx) {
    return mcpJson(
      { jsonrpc: "2.0", id: null, error: { code: -32600, message: "authentication required", data: { code: "unauthorized" } } },
      401,
    );
  }

  let payload: unknown;
  try {
    payload = await req.json();
  } catch {
    return mcpJson({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "parse error" } }, 400);
  }

  if (Array.isArray(payload)) {
    const responses = [];
    for (const msg of payload as JsonRpcRequest[]) {
      const r = await handleJsonRpc(ctx, msg);
      if (r) responses.push(r);
    }
    return mcpJson(responses);
  }

  const response = await handleJsonRpc(ctx, payload as JsonRpcRequest);
  // Notifications produce no response body → 202 Accepted.
  if (!response) return new Response(null, { status: 202, headers: { "OpenValue-Version": OPENVALUE_VERSION } });
  return mcpJson(response);
}

/** MCP streamable HTTP advertises GET for server→client SSE; the demo path is request/response. */
export async function GET(): Promise<Response> {
  return new Response("Method Not Allowed", { status: 405, headers: { allow: "POST" } });
}
