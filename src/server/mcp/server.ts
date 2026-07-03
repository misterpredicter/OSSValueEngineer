/**
 * MCP JSON-RPC dispatcher (CA9). A hand-rolled streamable-HTTP-compatible handler over the
 * declarative tool/resource/prompt registries. The `@modelcontextprotocol/sdk` is available for a
 * fuller transport swap, but the demo path is a stateless JSON-RPC handler so it runs cleanly in a
 * serverless Next route and stays fully unit-testable.
 *
 * THE load-bearing invariant (R12): for `tools/call` and `resources/read`, the required scope is
 * checked BEFORE the service call. An under-scoped caller gets `insufficient_scope` (naming the
 * scope) and the service is never reached. `callTool` exposes this as a pure function tests drive
 * directly.
 */

import type { AuthContext } from "../auth/types";
import { ValidationError } from "../services/errors";
import { requireScope } from "../rest/scopes";
import { JsonRpcCode, toMcpError } from "../errors";
import { TOOLS_BY_NAME, toolListing } from "./tools";
import { RESOURCES_BY_SCHEME, MCP_RESOURCES, parseResourceUri } from "./resources";
import { PROMPTS_BY_NAME, MCP_PROMPTS } from "./prompts";

export const MCP_PROTOCOL_VERSION = "2025-06-18";
export const MCP_SERVER_INFO = { name: "openvalue", title: "OpenValue", version: "openvalue.v1" };

export interface JsonRpcRequest {
  jsonrpc: "2.0";
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}
export interface JsonRpcResponse {
  jsonrpc: "2.0";
  id: string | number | null;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

/**
 * Execute a tool by name with scope gating BEFORE the service call. Returns the raw service
 * result. Throws `ApiError(insufficient_scope)` when the context lacks the tool's scope, and
 * `ValidationError` on bad args. Exposed for direct unit testing of the gate.
 */
export async function callTool(ctx: AuthContext, name: string, rawArgs: unknown): Promise<unknown> {
  const t = TOOLS_BY_NAME.get(name);
  if (!t) throw new ValidationError(`unknown tool: ${name}`);

  // 1. SCOPE CHECK FIRST — before any argument parsing or service invocation.
  requireScope(ctx, t.scope);

  // 2. validate args
  const parsed = t.input.safeParse(rawArgs ?? {});
  if (!parsed.success) throw new ValidationError(`invalid args for ${name}`, parsed.error.flatten());

  // 3. service call (its own can()/tenancy still applies inside)
  return t.run(ctx, parsed.data);
}

async function readResource(ctx: AuthContext, uri: string): Promise<unknown> {
  const parsed = parseResourceUri(uri);
  if (!parsed) throw new ValidationError(`unrecognized resource uri: ${uri}`);
  const def = RESOURCES_BY_SCHEME.get(parsed.scheme);
  if (!def) throw new ValidationError(`unknown resource scheme: ${parsed.scheme}`);
  requireScope(ctx, def.scope); // scope BEFORE service call
  return def.read(ctx, parsed.id);
}

function ok(id: JsonRpcRequest["id"], result: unknown): JsonRpcResponse {
  return { jsonrpc: "2.0", id: id ?? null, result };
}
function fail(id: JsonRpcRequest["id"], err: unknown): JsonRpcResponse {
  return { jsonrpc: "2.0", id: id ?? null, error: toMcpError(err) };
}

/**
 * Handle one JSON-RPC request against the authenticated context. Returns a response, or null for
 * a notification (no `id`). Tool/resource errors are returned as JSON-RPC errors, not thrown.
 */
export async function handleJsonRpc(ctx: AuthContext, req: JsonRpcRequest): Promise<JsonRpcResponse | null> {
  const isNotification = req.id === undefined;
  try {
    switch (req.method) {
      case "initialize":
        return ok(req.id, {
          protocolVersion: MCP_PROTOCOL_VERSION,
          serverInfo: MCP_SERVER_INFO,
          capabilities: { tools: {}, resources: {}, prompts: {} },
        });
      case "ping":
        return ok(req.id, {});
      case "notifications/initialized":
        return null;
      case "tools/list":
        return ok(req.id, {
          tools: toolListing().map((t) => ({
            name: t.name,
            description: t.description,
            inputSchema: { type: "object" },
            _meta: { scope: t.scope, write: t.write },
          })),
        });
      case "tools/call": {
        const name = String(req.params?.name ?? "");
        const args = (req.params?.arguments ?? {}) as Record<string, unknown>;
        const result = await callTool(ctx, name, args);
        return ok(req.id, {
          content: [{ type: "text", text: JSON.stringify(result ?? null) }],
          isError: false,
        });
      }
      case "resources/list":
        return ok(req.id, {
          resources: MCP_RESOURCES.map((r) => ({
            uri: `${r.scheme}://`,
            name: r.scheme,
            description: r.description,
            _meta: { scope: r.scope },
          })),
        });
      case "resources/read": {
        const uri = String(req.params?.uri ?? "");
        const contents = await readResource(ctx, uri);
        return ok(req.id, { contents: [{ uri, mimeType: "application/json", text: JSON.stringify(contents ?? null) }] });
      }
      case "prompts/list":
        return ok(req.id, {
          prompts: MCP_PROMPTS.map((p) => ({ name: p.name, description: p.description, arguments: p.arguments })),
        });
      case "prompts/get": {
        const name = String(req.params?.name ?? "");
        const p = PROMPTS_BY_NAME.get(name);
        if (!p) throw new ValidationError(`unknown prompt: ${name}`);
        const args = (req.params?.arguments ?? {}) as Record<string, string>;
        return ok(req.id, {
          description: p.description,
          messages: p.build(args).map((m) => ({ role: m.role, content: { type: "text", text: m.text } })),
        });
      }
      default:
        if (isNotification) return null;
        return { jsonrpc: "2.0", id: req.id ?? null, error: { code: JsonRpcCode.MethodNotFound, message: `method not found: ${req.method}` } };
    }
  } catch (err) {
    if (isNotification) return null;
    return fail(req.id, err);
  }
}
