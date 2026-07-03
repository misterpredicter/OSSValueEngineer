# OpenValue REST API (as built)

This documents the REST surface exactly as implemented in `src/app/api/**` and
`src/server/rest/**`. Where a route is advertised in the OpenAPI document but has no physical
handler, that is called out — the generated spec is intentionally broader than the shipped
handlers (see [Route inventory](#route-inventory)). Evidence tags: `[Our design]` for
OpenValue-original mechanics; `[MVP stub]` for intentional stubs per blueprint §B.10.

## Base path and versioning

- Versioned resources live under `/api/v1`. `[Our design]`
- Every response carries an `OpenValue-Version: openvalue.v1` header (`src/server/errors.ts`,
 `OPENVALUE_VERSION`). It is set by the shared `json()` / `noContent()` / `problemResponse()`
 helpers, so it appears on success and error responses alike.
- Non-versioned auth/collaboration endpoints live outside `/api/v1`: `/api/auth/*`,
 `/api/oauth/*`, `/api/share/*`, `/api/scim/v2/*`, `/api/mcp`, `/api/agent/*`.

## Authentication

Identity is resolved once per request by `buildAuthContext` (`src/server/auth/context.ts`).
Credential precedence is fixed:

1. **PAT / OAuth bearer** — `Authorization: Bearer <token>`. Resolved by `resolveBearer`
 (`src/server/auth/tokens.ts`) via SHA-256 hash lookup; rejected if unknown, expired, or
 revoked.
2. **Session cookie** — `ov_session` (set by `POST /api/auth/login`).
3. **Dev auto-login** — only when `OPENVALUE_DEV_AUTOLOGIN=1`. Authenticates as the seed admin
 (earliest workspace, its earliest active owner/admin) with scope `admin:*`. This is what lets
 the offline demo boot with no login. Never enabled in production. `[Our design]`

**Forged-header immunity:** tenant key, principal, org role, and scopes come *only* from the
server-side token/session row. Client-supplied `X-Workspace-Id`, `role`, `ownerId`, `isAdmin`,
or body fields are never consulted (`src/server/auth/context.ts` header comment).

### Personal Access Tokens

- Printable prefix `ov_pat_` (`PAT_PREFIX`, `src/server/auth/tokens.ts`). Only the SHA-256 hash
 is stored (`AccessToken.tokenHash`); the raw token is returned exactly once by `createPat`.
- Default TTL 365 days. Scopes are stored space-separated and split back into an array at
 resolution time.
- The same `AccessToken` table and `resolveBearer` resolver back both `kind: "pat"` and
 `kind: "oauth"` tokens. A PAT resolves to `principalType: "service"`; an OAuth token to `user`.

### Granular scopes

Defined in `src/server/rest/scopes.ts`. Writes are default-off — a PAT minted with only
`cases:read` cannot call a `cases:write` route. Scope is checked at the transport boundary via
`requireScope(ctx, "...")` **before** the service is reached (`R12`), so an under-scoped caller
gets `insufficient_scope` naming the exact missing scope.

```
cases:read cases:write
framework:read framework:write
analytics:read metrics:write
export:read export:write
collab:write crm:read crm:write
webhooks:admin mcp:admin
admin:* (superuser wildcard)
```

Wildcard rule (`hasScope`): `admin:*` satisfies everything; a `foo:*` grant satisfies any
`foo:<verb>`.

## Pagination

Cursor (keyset) pagination, `src/server/rest/pagination.ts`. `[Our design]`

- Query params: `?cursor=<opaque>&limit=<1..100>`. `limit` defaults to 25 (`DEFAULT_LIMIT`),
 clamps to `MAX_LIMIT = 100`; a non-numeric or out-of-range limit is a `400`.
- Stable order: `updatedAt desc, id desc`. Fetches `limit + 1` rows to detect a further page
 without a second count query.
- Cursor is `base64url("<sortValueISO>|<id>")` and is opaque to clients. A malformed cursor is a
 `400 bad_request` (`"invalid cursor"`), never a silent reset.
- Response envelope: `{ "data": [...], "nextCursor": "<opaque>" | null }`. `nextCursor` is
 `null` on the last page.

## Idempotency

`Idempotency-Key` header, opt-in per request, `src/server/rest/idempotency.ts`. `[Our design]`

- Applies to POST mutations that opt in (create business case, record measurement, export, etc.).
- The first response `(statusCode, body)` is stored keyed by `(workspaceId, route, key)` in the
 `IdempotencyKey` table. A replay with the same key returns the stored response and never
 re-runs the mutation.
- A replayed response carries `Idempotency-Replayed: true`.
- Concurrent double-submit: the loser of the insert race is served the winner's stored response.
- With no `Idempotency-Key` header the mutation runs normally with no persistence.

## Errors — RFC 9457 problem+json

All errors flow through `problemResponse()` (`src/server/errors.ts`) and are returned as
`Content-Type: application/problem+json`. Shape:

```json
{
 "type": "https://openvalue.dev/problems/insufficient_scope",
 "title": "Forbidden",
 "status": 403,
 "code": "insufficient_scope",
 "detail": "missing required scope: cases:write",
 "requiredScope": "cases:write",
 "heldScopes": ["cases:read"]
}
```

- `type` is a stable URN under `https://openvalue.dev/problems/`; `code` is a machine-stable slug.
- Validation errors (`ServiceError` code `validation`) attach a `errors` field (Zod flatten shape).
- Scope failures attach `requiredScope` + `heldScopes`; rate limiting attaches `retryAfter`.

Status mapping (`STATUS_BY_CODE` + boundary `ApiError` factories):

| code | status |
|------|--------|
| `bad_request` | 400 |
| `unauthorized` | 401 |
| `forbidden` / `insufficient_scope` | 403 |
| `not_found` | 404 |
| `conflict` / `invariant` | 409 |
| `validation` | 422 |
| `rate_limited` | 429 |
| `internal` | 500 |

Security note: a cross-tenant id resolves to `404 not_found`, never `403` — no existence oracle
(`src/server/errors.ts` header).

## OpenAPI

`GET /api/v1/openapi.json` returns an OpenAPI **3.1.0** document, **public / no auth** so tooling
can discover the surface. It is generated deterministically from a hand-authored typed registry
(`ROUTE_REGISTRY` in `src/server/rest/openapi.ts`), not codegen. The document declares a
`bearerAuth` HTTP-bearer security scheme (`bearerFormat: ov_pat`), a shared `Problem` schema, the
`/api/v1` server, and per-operation `cursor`/`limit`/`Idempotency-Key` parameters where relevant.

> **The OpenAPI document advertises the full blueprint §B.5 surface (33 operations), but only a
> subset has physical Next.js route handlers today.** The registry comment states this is
> intentional — the doc is complete "even where a physical Next route handler is a thin
> passthrough or a later wave adds depth." Treat the [physical route table](#physically-implemented-routes)
> below as the source of truth for what actually responds.

## Route inventory

### Physically implemented routes

These have handler files under `src/app/api/` and respond today.

| Method | Path | Scope | Idempotent | Notes |
|--------|------|-------|------------|-------|
| GET | `/api/v1/business-cases` | `cases:read` | — | cursor-paginated |
| POST | `/api/v1/business-cases` | `cases:write` | yes | returns case + baseline scenario |
| GET | `/api/v1/business-cases/{id}` | `cases:read` | — | cross-tenant id → 404 |
| POST | `/api/v1/business-cases/{id}/export` | `export:write` | (service) | `json` / `csv` / `md`; native content-type |
| POST | `/api/v1/business-cases/{id}/export/slides` | `export:write` | — | `[MVP stub]` returns `{status:"stubbed"}` |
| GET | `/api/v1/scenarios/{id}/measurements` | `cases:read` | — | requires `?calcInputId=` |
| POST | `/api/v1/scenarios/{id}/measurements` | `metrics:write` | yes | upsert by `(calcInputId, month)` |
| GET | `/api/v1/scenarios/{id}/value-summary` | `cases:read` | — | realized vs estimated rollup |
| GET | `/api/v1/webhooks` | `webhooks:admin` | — | secrets stripped |
| POST | `/api/v1/webhooks` | `webhooks:admin` | — | register HMAC endpoint |
| GET | `/api/v1/openapi.json` | none | — | OpenAPI 3.1 document |
| GET | `/api/share/{token}/present` | share token | — | redacted external DTO |
| POST | `/api/share/{token}/verify` | share token | — | email-verify stub; sets cookie |
| POST | `/api/auth/login` | none | — | password + MFA → `ov_session` cookie |
| POST | `/api/auth/logout` | session | — | |
| GET | `/api/oauth/authorize` | session | — | scaffolded (PKCE authz-code) |
| POST | `/api/oauth/token` | none | — | scaffolded (code / refresh grants) |
| POST/GET | `/api/scim/v2/Users` (+`/{id}`) | SCIM token | — | SCIM 2.0 provisioning |
| POST | `/api/mcp` | bearer + scopes | — | MCP JSON-RPC transport |
| various | `/api/agent/*` | session/scope | — | agent sessions, changes, undo |

Note the path shape differs from the OpenAPI registry in two places:
`measurements` and `value-summary` are physically nested under `/scenarios/{id}/...`, and share
present/verify live under `/api/share/...`, not `/api/v1`.

### Registry-only (advertised in openapi.json, no handler yet)

`PATCH /business-cases/{id}`, `/business-cases/{id}/scenarios`, `/business-cases/{id}/cards`,
`/business-cases/{id}/value-hypothesis`, `/business-cases/{id}/close-won`,
`/business-cases/{id}/share`, `/scenarios/{id}`, `/scenarios/{id}/investment`,
`/scenarios/{id}/convert-calculation`, `/value-frameworks`,
`/value-frameworks/{id}/use-cases`, `/global-inputs`, `/roi-guardrail`, `/accounts`,
`/accounts/{id}/metrics`, `/analytics/pipeline`, `/analytics/use-cases`, `/exports/{id}`,
`DELETE /webhooks/{id}`, `/mcp-connections`, `/audit`, `/integrations`, `/sync-runs`.

Most of these are reachable through the service layer / MCP tools and the UI; they simply do not
yet have a dedicated `/api/v1` REST handler. Do not depend on them over REST.

### Scaffolded (present but not a full implementation)

- **OAuth2** (`/api/oauth/authorize`, `/api/oauth/token`): full PKCE authorization-code and
 refresh-token rotation logic exists in `src/server/rest/oauth.ts`, but the surface is labeled
 scaffolded in the handlers. Tokens share the PAT `AccessToken` table.
- **Slides export**: `[MVP stub]` — always `{status:"stubbed"}`, never renders a deck.
- **Share email verification**: `[MVP stub]` — `verifyShareEmail` marks a collaborator verified
 without sending mail; the returned collaborator id is the bearer proof for `/present`.

## Worked examples

### Create a business case

```http
POST /api/v1/business-cases
Authorization: Bearer ov_pat_9f3c...
Content-Type: application/json
Idempotency-Key: 2c1e-req-01

{ "name": "Acme rollout", "ownerUserId": "user_123", "currency": "USD" }
```

Request schema (`createSchema`, `businessCaseService.ts`): `name` (required),
`ownerUserId` (required), optional `opportunityId`, `currency` (3-letter), `contractLengthMonths`
(positive int, default 12), `levelOfDetail` (`LOW`/`MEDIUM`/`HIGH`, default `LOW`).

`201 Created` — the response returns the case **and its auto-created baseline scenario**:

```json
{
 "businessCase": {
 "id": "bc_abc", "workspaceId": "ws_1", "opportunityId": null,
 "name": "Acme rollout", "ownerUserId": "user_123", "currency": "USD",
 "contractLengthMonths": 12, "frameworkVersionRef": 1,
 "lifecycle": "draft", "levelOfDetail": "LOW"
 },
 "baselineScenario": {
 "id": "sc_def", "workspaceId": "ws_1", "businessCaseId": "bc_abc",
 "name": "Baseline", "kind": "baseline", "isRealization": false
 }
}
```

A retry with the same `Idempotency-Key` returns this exact body with `Idempotency-Replayed: true`.
Linking an `opportunityId` that already has a case → `409 conflict`.

### Record a measurement

```http
POST /api/v1/scenarios/sc_def/measurements
Authorization: Bearer ov_pat_9f3c...
Content-Type: application/json
Idempotency-Key: meas-2026-05-01

{ "calcInputId": "ci_789", "month": "2026-05", "value": 5000, "source": "manual" }
```

Schema (`recordSchema`): `calcInputId` (required), `month` (`YYYY-MM`), `value` (finite number),
optional `source` (`manual`/`csv`/`warehouse`/`customer_reported`, default `manual`). The scenario
id in the path scopes UI navigation; the measurement is keyed by `(calcInputId, month)` and
**upserted** — a second write to the same month updates the row.

Note on units: for a Currency-typed `CalcInput` the submitted `value` is stored in **minor units**
(`$5,000` → `500000`) to match the frozen baseline (`normalizeMeasuredValue`, review finding B2).
Non-currency drivers pass through unchanged.

`201 Created`:

```json
{ "id": "m_001", "workspaceId": "ws_1", "calcInputId": "ci_789",
 "month": "2026-05", "value": 500000, "source": "manual" }
```

### Get a value summary

```http
GET /api/v1/scenarios/sc_def/value-summary
Authorization: Bearer ov_pat_9f3c...
```

`200 OK` (`ValueSummaryRow`, all money fields in minor units):

```json
{
 "id": "vs_1", "scenarioId": "sc_def",
 "realizedToDateMinor": 500000, "estimatedToDateMinor": 1200000,
 "perUseCaseJson": [
 { "cardId": "uc_1", "cardName": "Support deflection",
 "valueCategory": "cost_reduction", "realizedMinor": 500000, "estimatedMinor": 1200000 }
 ],
 "overTimeJson": [
 { "month": "2026-05", "realizedMinor": 500000, "estimatedMinor": 400000,
 "cumulativeRealizedMinor": 500000, "cumulativeEstimatedMinor": 400000 }
 ]
}
```

Unknown/cross-tenant scenario id → `404 not_found`.

### Present a shared case (external)

No org session — the token in the path is the proof (`buildGuestContext`).

```http
GET /api/share/tok_abcdef/present
Cookie: ov_share_verify=collab_55 # only when the link sets requireEmailVerify
```

If the link requires email verification, the caller first posts to `/api/share/{token}/verify`
with `{ "email": "...": }`; that stub sets the `ov_share_verify` cookie to a server-minted
collaborator id, which `/present` re-checks against the link.

`200 OK` — the redacted external DTO (`PresentDto`). Financial and PII fields are stripped
defensively via the guest redactor, and it never carries `guardrailFlag` or internal notes even
when the case is out of ROI guardrail (`R6`):

```json
{
 "businessCase": { "id": "bc_abc", "name": "Acme rollout", "currency": "USD",
 "contractLengthMonths": 12, "status": "shared" },
 "scenarios": [ { "id": "sc_def", "name": "Baseline", "kind": "baseline", "isRealization": false } ],
 "cards": [ { "id": "uc_1", "scenarioId": "sc_def", "name": "Support deflection",
 "description": null, "category": "cost_reduction" } ],
 "presentedAt": "2026-07-02T00:00:00.000Z"
}
```

Unknown / revoked / expired token → `404`. Missing/invalid verification proof on a
verify-required link → `401`.
