/**
 * `/api/v1/webhooks` (CA9, `webhooks:admin`). GET lists endpoints (secrets stripped); POST
 * registers a new HMAC-signed endpoint. Registration is admin-gated in the service.
 */

import { restContext, json, readJson } from "@/server/rest/respond";
import { requireScope } from "@/server/rest/scopes";
import { createWebhookEndpoint, listWebhookEndpoints } from "@/server/services/webhookService";
import { badRequest, problemResponse } from "@/server/errors";

export async function GET(req: Request): Promise<Response> {
  try {
    const ctx = await restContext(req);
    requireScope(ctx, "webhooks:admin");
    return json({ data: await listWebhookEndpoints(ctx) });
  } catch (err) {
    return problemResponse(err);
  }
}

export async function POST(req: Request): Promise<Response> {
  try {
    const ctx = await restContext(req);
    requireScope(ctx, "webhooks:admin");
    const body = await readJson(req);
    const url = typeof body.url === "string" ? body.url : "";
    const secret = typeof body.secret === "string" ? body.secret : "";
    const eventTypes = typeof body.eventTypes === "string" ? body.eventTypes : "*";
    if (!url || !secret) throw badRequest("url and secret are required");
    const ep = await createWebhookEndpoint(ctx, { url, secret, eventTypes });
    const { secretRef: _s, ...safe } = ep;
    return json(safe, 201);
  } catch (err) {
    return problemResponse(err);
  }
}
