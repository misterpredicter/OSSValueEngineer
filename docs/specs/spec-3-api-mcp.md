# Spec 3 — API & MCP-First Platform

**Component:** OpenValue programmable value-intelligence backend (REST/OpenAPI + hosted MCP server + BYOM inbound + webhooks).
**Status:** Implementation-ready. A coding agent should be able to build from this spec without re-reading the research.
**Primary research:** the internal research corpus (heavily), with `agent-g-security.md`, `agent-d-data-model.md`, and `docs/product-dossier.md` §10–§12, §15.
**Evidence discipline preserved.** Tags: `[Observed/Public]` (in the reference platform's public docs), `[Inferred]`, `[Assumption]`, `[Unknown]`. Anything beyond observed behavior is labeled **[Our design]** or **[Open-source extension]**. No the reference platform proprietary text, UI, or brand is reproduced.

**Target stack (fixed):** TypeScript strict; Next.js 15 App Router (single app: UI + REST route handlers under `app/api/...`); Prisma ORM on SQLite for the runnable local demo (Postgres-compatible schema); MCP server via `@modelcontextprotocol/sdk` exposed over HTTP in the same Next.js app; React 19; Vitest; deterministic seed. AI behind a provider abstraction with a no-key MOCK MODE (offline default); Anthropic is the real provider when `ANTHROPIC_API_KEY` is set. Background jobs via a simple in-process scheduler abstraction (no Redis). Runs with `npm install && npm run db:setup && npm run seed && npm run dev`.

**Design north star.** the reference platform's integration surface is MCP-first with **no documented public REST API** and a **single `read` OAuth scope that nonetheless fronts write tools** [Observed/Public — ME01, ME13, ME15]. OpenValue's OSS wedge is *programmability with real WRITE access under proper granular scopes*: a documented REST core, an MCP server that is a thin adapter over it, and first-class write tools that the reference platform's public docs gate or under-scope. **[Our design]**

---

## Goals

1. Ship a documented public **REST API** (`/api/v1`) covering every product operation — the gap the reference platform's public surface leaves. **[Our design — ME §5]**
2. Ship a hosted **MCP server** over HTTP in the same app that **mirrors and exceeds** the reference platform's ~23 observed tool categories, with real, scope-gated **write** tools. **[Our design — ME §4, exceeds ME03]**
3. Enforce **granular OAuth2 + PKCE scopes** (`read`/`write`/`admin` families, default-off writes), fixing the reference platform's single-`read`-scope inconsistency. **[Our design — ME §6, ME13]**
4. Log **every agent action** under the acting user (append-only, before/after diffs), matching the reference platform's "logged under your user" behavior and going further. **[Our design, learns from Observed — ME §9]**
5. Ship **outbound webhooks / event subscriptions** — a capability absent from the reference platform's public docs. **[Our design — ME §8]**
6. Ship **inbound BYOM** (Bring Your Own MCP) with mandatory **SSRF protections**, paralleling the reference platform's BYOM. **[Our design, parallels Observed — ME §2, §7]**
7. Run **fully offline** in mock mode; the demo needs no external network, no Redis, no cloud warehouse.

## Non-goals

- Not building CRM/warehouse connector internals (Salesforce/HubSpot/Snowflake/BigQuery live in Spec on integrations). This spec defines the **API/MCP/event contracts** those connectors ride on. **[Our design]**
- Not shipping a BI/analytics engine; analytics endpoints return computed rollups only (Spec on analytics owns the engine). **[Our design]**
- No file/CSV bulk export in MVP (the reference platform's "export" is warehouse-sync, not file download [Observed/Public — ME10]); OpenValue adds JSON export as an OSS extension, deferred to Ambitious.
- Not implementing SAML/SCIM here (security spec owns SSO); this spec assumes an authenticated `User` + `Workspace` context exists.
- No multi-region, no distributed rate-limiter (single-process token bucket for MVP).

## User stories

### Persona: Integration Developer (builds against OpenValue)
1. As a developer, I can read the OpenAPI 3.1 document at `/api/v1/openapi.json` and generate a typed client, so I never guess a shape.
2. As a developer, I create a business case with `POST /api/v1/business-cases` and an `Idempotency-Key`, and a retried request returns the same resource, not a duplicate.
3. As a developer, I list business cases with cursor pagination and stable ordering, so I can page a large pipeline deterministically.
4. As a developer, I subscribe a webhook to `business_case.status_changed` and verify the HMAC signature, so I react to closes without polling.

### Persona: Agent / MCP Client (Claude, n8n, Glean, generic)
5. As an MCP client, I self-register via dynamic client registration and complete OAuth2 Authorization-Code + PKCE, receiving only the scopes the user consented to.
6. As an agent with `cases:read`, I call `business_case_list` and `business_case_get` and see only data the acting user can view. **[Observed/Public — per-user visibility, ME01]**
7. As an agent with `cases:write`, I call `create_smart_business_case` (mirrors the reference platform [Observed/Public — ME04]) and `business_case_update`, `calculation_build`, `measurement_record` (write tools the reference platform's public scope under-exposes — **the OSS wedge**).
8. As an agent, when I lack the scope for a tool, I get a structured `insufficient_scope` error naming the scope I need, not a silent partial success.
9. As an agent, I read the `business-case://{id}` MCP resource for read-only structured context and invoke the `deal_prep` prompt for a guided workflow. **[Our design, mirrors Observed guided workflows — ME §4.3]**

### Persona: Workspace Admin
10. As an admin, I register an inbound BYOM server (`POST /api/v1/mcp-connections`) with `none | api_key | oauth2` auth, and OpenValue refuses non-HTTPS or private/metadata-IP targets (SSRF guard). **[Our design, parallels Observed — ME06, ME §7]**
11. As an admin, I review the append-only audit log (`GET /api/v1/audit`) filtered by actor, tool, and scope, and see the before/after diff of every agent write.
12. As an admin, I grant a machine PAT scoped to `metrics:write` only, so a warehouse job can ingest realized-value metrics and nothing else.

### Persona: RevOps / Value Engineer (consumes via automation)
13. As a value engineer, I ingest monthly realized-value measurements via `POST /api/v1/accounts/{id}/metrics` on the `(account, metric, period)` contract, so actuals flow into realization tracking. **[Observed/Public warehouse contract — ME09]**
14. As RevOps, I read `GET /api/v1/analytics/pipeline?group_by=stage` to power an external dashboard.

## System requirements

**SR1. Single Next.js app, two surfaces over one core.**
- REST route handlers live under `app/api/v1/**/route.ts`.
- MCP server mounts at `app/api/mcp/route.ts` (streamable HTTP + SSE via `@modelcontextprotocol/sdk`), and is a **thin adapter** that calls the same service layer as REST. No business logic duplicated. **[Our design — ME §5 "MCP is a thin adapter over the REST core"]**
- OAuth endpoints under `app/api/oauth/**` (`/authorize`, `/token`, `/register`, `/.well-known/oauth-authorization-server`).

**SR2. Service layer.** `src/server/services/*` (e.g. `businessCaseService`, `analyticsService`, `metricService`, `mcpConnectionService`). Every service method takes an `AuthContext { workspaceId, userId, scopes[], tokenId, actor }` and enforces `can(principal, permission, object)` before touching data. Both REST and MCP construct an `AuthContext` and call these methods. This is the single choke point for authz + audit.

**SR3. AuthN/AuthZ.**
- Bearer tokens: (a) OAuth2 access tokens (opaque, DB-backed) for interactive/agent clients; (b) machine PATs (prefix `ov_pat_`) for server-to-server. **[Our design — ME §6]**
- OAuth2 **Authorization Code + PKCE (S256 required)**, refresh-token rotation with **reuse detection**, dynamic client registration (RFC 7591), discovery (RFC 8414). **[Our design, learns from Observed — ME01, G §OAuth]**
- Access tokens ≤15 min; refresh idle ≤30 days, hard max 90 days from original auth (mirrors the reference platform's lifetimes) **[Observed/Public — ME02]**; rotation on every use.
- Every token is bound to exactly one `workspace_id` and carries a scope set. Cross-workspace object access returns **404, never 403** (no existence oracle). **[Our design — G tenant isolation]**

**SR4. Scopes (granular; writes default-off).** **[Our design — ME §6, fixes ME13]**

| Scope | Grants |
|---|---|
| `cases:read` / `cases:write` | business cases, scenarios, calculations, overview, value hypothesis |
| `framework:read` / `framework:write` | value framework, use cases, global inputs |
| `analytics:read` | pipeline + use-case analytics |
| `metrics:write` | realized-value measurement ingest |
| `export:read` / `export:write` | export/slide/warehouse jobs |
| `collab:write` | invite collaborators |
| `crm:read` / `crm:write` | account/opportunity upsert |
| `webhooks:admin` | webhook endpoint management |
| `mcp:admin` | inbound BYOM connection management |
| `admin:*` | superset (workspace admin) |

Consent screen lists requested scopes individually; write and admin scopes are unchecked by default. A token that lacks a tool's scope gets `insufficient_scope` (REST 403 problem+json / MCP tool error) naming the required scope.

**SR5. Idempotency.** Every mutating REST endpoint and every MCP write tool accepts an idempotency key (`Idempotency-Key` header / `idempotency_key` arg). Keys stored per `(workspace_id, key, route)` with the response snapshot for 24h; a replay returns the stored response. **[Our design — ME §5]**

**SR6. Rate limiting.** Per-token and per-workspace token buckets, separate ceilings for read / write / export. Over-limit → REST `429` + `Retry-After`; MCP tool error `rate_limited`. In-process `Map`-backed limiter for MVP (documented swap to Redis for multi-instance Postgres deployments). **[Our design — ME §9; the reference platform enforces unspecified limits, Observed ME01]**

**SR7. Errors.** REST uses **RFC 9457 problem+json** (`type`, `title`, `status`, `detail`, `instance`, plus `errors[]` for validation). MCP tools return `isError: true` content with a stable machine `code`. Shared error taxonomy in `src/server/errors.ts`. **[Our design — ME §5]**

**SR8. Versioning.** URI major `/api/v1`; minor changes signalled by `OpenValue-Version` date response header. MCP `tools/list` is **explicitly versioned** via a `server.version` and a per-tool `x-ov-since`; the exposed toolset is explicit, not client-dependent guesswork (the reference platform's "7 vs 23 tools" ambiguity is a lesson to avoid). **[Our design — ME §1.3, §5]**

**SR9. Offline/mock.** No endpoint requires network egress in mock mode. AI-backed tools (`create_smart_business_case` use-case recommendation, value-hypothesis generation) call the provider abstraction (`src/server/ai/provider.ts`); with no `ANTHROPIC_API_KEY` the **MockProvider** returns deterministic, seeded recommendations. Async jobs (export, slide) run through the in-process scheduler and complete synchronously-then-poll in mock mode.

**SR10. SSRF hardening** on every user-influenced outbound fetch (BYOM registration + calls, webhook delivery, any future web research): HTTPS-only; resolve DNS then block private/link-local/loopback/ULA/metadata ranges (`10/8`, `172.16/12`, `192.168/16`, `127/8`, `169.254/16`, `::1`, `fc00::/7`, `169.254.169.254`, `fd00:ec2::254`); re-check on every redirect; **resolve-then-connect pinning** (DNS-rebind defense); response size + time caps; per-request server-side credential injection so secrets never reach the browser. **[Our design — parallels Observed ME06 "private network access prevention"; G SSRF]**

## Data model implications

New/extended Prisma models (SQLite for demo, Postgres-compatible: `String` ids, `DateTime`, `Json` via Prisma `Json` type — documented that on SQLite `Json` maps to TEXT; no SQLite-only pragmas; enums represented as `String` + app-level union types for portability). **[Our design]**

```prisma
// --- OAuth / tokens ---
model OAuthClient {
 id String @id @default(cuid())
 workspaceId String
 clientId String @unique
 clientSecret String? // null for public PKCE clients
 redirectUris String // JSON array (SQLite TEXT / Postgres JSONB)
 grantTypes String // JSON array
 dynamic Boolean @default(false) // RFC 7591 self-registered
 createdAt DateTime @default(now())
}
model OAuthAuthCode {
 code String @id
 clientId String
 workspaceId String
 userId String
 scopes String // space-delimited
 codeChallenge String
 codeChallengeMethod String // "S256"
 redirectUri String
 expiresAt DateTime
 consumedAt DateTime?
}
model AccessToken {
 id String @id @default(cuid())
 tokenHash String @unique // sha256(token); raw never stored
 kind String // "oauth" | "pat"
 workspaceId String
 userId String
 clientId String?
 scopes String // space-delimited
 expiresAt DateTime
 revokedAt DateTime?
 createdAt DateTime @default(now())
}
model RefreshToken {
 id String @id @default(cuid())
 tokenHash String @unique
 accessTokenId String
 workspaceId String
 userId String
 clientId String
 familyId String // rotation family for reuse detection
 rotatedFrom String?
 usedAt DateTime? // set on use; reuse => revoke whole family
 expiresAt DateTime // idle 30d
 hardExpiresAt DateTime // 90d from original auth
 revokedAt DateTime?
}

// --- Idempotency ---
model IdempotencyKey {
 id String @id @default(cuid())
 workspaceId String
 route String
 key String
 responseJson String // stored response snapshot (TEXT/JSONB)
 statusCode Int
 createdAt DateTime @default(now())
 @@unique([workspaceId, route, key])
}

// --- Agent action / audit log (append-only) ---
model AuditEvent {
 id String @id @default(cuid())
 workspaceId String
 actorUserId String // the human behind the agent
 tokenId String?
 surface String // "rest" | "mcp" | "byom"
 action String // e.g. "business_case.create"
 toolOrRoute String
 scopesUsed String
 requestId String
 objectType String?
 objectId String?
 beforeJson String? // null for reads; diff snapshot for writes
 afterJson String?
 outcome String // "ok" | "denied" | "error"
 prevHash String? // hash-chain for tamper evidence
 hash String
 createdAt DateTime @default(now())
 @@index([workspaceId, createdAt])
}

// --- Webhooks (outbound) ---
model WebhookEndpoint {
 id String @id @default(cuid())
 workspaceId String
 url String
 secret String // HMAC signing key (write-only via API)
 events String // JSON array of event types
 active Boolean @default(true)
 createdAt DateTime @default(now())
}
model WebhookDelivery {
 id String @id @default(cuid())
 endpointId String
 eventId String
 eventType String
 payloadJson String
 status String // "pending" | "delivered" | "failed" | "dead"
 attempts Int @default(0)
 nextAttempt DateTime?
 lastError String?
 createdAt DateTime @default(now())
}

// --- Inbound BYOM ---
model McpConnection {
 id String @id @default(cuid())
 workspaceId String
 name String
 url String
 authType String // "none" | "api_key" | "oauth2"
 // secrets stored encrypted, never returned to browser:
 apiKeyCipher String?
 oauthTokenCipher String?
 scope String // "org_shared" | "per_user"
 protocolVersion String @default("2024-11-05") // matches Observed BYOM, ME06
 enabled Boolean @default(false) // admin must enable after consent
 createdAt DateTime @default(now())
}
```

- Business-case / framework / measurement models are **owned by the data-model spec**; this spec consumes them via the service layer. Field names used in examples (`annualBenefit`, `annualInvestment`, `roi`, `paybackMonths`, `currency`, `status ∈ draft|active|won|lost|archived`) align with dossier §12 and ME §4. **[Observed/Public totals shape — ME04/ME §4]**
- `Measurement` ingest maps to the observed warehouse view contract: `accountId (STRING)`, `externalMetricId (STRING)`, `value (FLOAT — FLOAT64 in warehouse)`, `measuredAt (TIMESTAMP)`, `period (STRING YYYY-MM)`. **[Observed/Public — ME09]**

## API implications

### REST surface (`/api/v1`) — resources & methods **[Our design — ME §5.1]**

| Resource | Methods |
|---|---|
| `/business-cases` | `GET` (list, filter, cursor), `POST` (create) |
| `/business-cases/{id}` | `GET`, `PATCH`, `DELETE` |
| `/business-cases/{id}/scenarios` | `GET`, `POST` |
| `/scenarios/{id}` | `GET`, `PATCH` |
| `/business-cases/{id}/calculations` | `GET`, `POST` |
| `/calculations/{id}` | `PATCH`, `DELETE` |
| `/value-frameworks` | `GET`, `POST` |
| `/value-frameworks/{id}/use-cases` | `GET`, `POST` |
| `/global-inputs` | `GET`, `POST`, `PATCH` |
| `/accounts` | `GET`, `POST` (CRM upsert) |
| `/accounts/{id}/metrics` | `GET`, `POST` (realized-value ingest) |
| `/analytics/pipeline` | `GET` |
| `/analytics/use-cases` | `GET` |
| `/exports` | `POST` (start job), `GET` (list) |
| `/exports/{jobId}` | `GET` (status + url) |
| `/webhooks` | `GET`, `POST`, `DELETE` |
| `/mcp-connections` | `GET`, `POST`, `DELETE` (BYOM) |
| `/audit` | `GET` (admin) |
| `/openapi.json` | `GET` (OpenAPI 3.1 document) |

**Conventions.** JSON bodies; `Authorization: Bearer`; cursor pagination (`?cursor=&limit=` where `limit ∈ 1..100`, default 25; opaque base64 cursor of `(sortKey,id)`, stable order by `updatedAt desc, id desc`); `Idempotency-Key` on all mutations; RFC 9457 errors; `OpenValue-Version` header.

**Example: create business case (idempotent).**
```http
POST /api/v1/business-cases
Authorization: Bearer ov_at_...
Idempotency-Key: 4b7c-... 
Content-Type: application/json

{ "mode": "smart", "accountId": "acc_123", "useCaseIds": ["uc_1","uc_2"], "currency": "USD" }
```
```http
201 Created
OpenValue-Version: 2026-07-02
{ "id": "bc_789", "name": "Acme — Platform Consolidation", "status": "draft",
 "accountId": "acc_123", "ownerId": "usr_9",
 "totals": { "annualBenefit": 420000, "annualInvestment": 90000, "roi": 4.67, "paybackMonths": 3 },
 "createdAt": "2026-07-02T00:00:00Z" }
```

**Example: list (cursor pagination).**
```http
GET /api/v1/business-cases?status=active&limit=25&cursor=eyJ1IjoiMjAyNi0wNy0wMSJ9
200
{ "items": [ { "id":"bc_789","name":"...","status":"active","accountId":"acc_123",
 "ownerId":"usr_9","annualBenefit":420000,"annualInvestment":90000,
 "roi":4.67,"paybackMonths":3,"currency":"USD","updatedAt":"2026-07-01T..." } ],
 "nextCursor": "eyJ1IjoiMjAyNi0wNi0zMCJ9" }
```

**Example: realized-value metric ingest (async accept).** **[Observed/Public contract — ME09]**
```http
POST /api/v1/accounts/acc_123/metrics
Authorization: Bearer ov_pat_... // scope: metrics:write
{ "metrics": [ { "externalMetricId":"support_tickets","value":1240.0,
 "measuredAt":"2026-06-30T00:00:00Z","period":"2026-06" } ] }
202 Accepted
{ "ingested": 1, "rejected": [] }
```

**Example: analytics.**
```http
GET /api/v1/analytics/pipeline?period=2026-Q2&group_by=stage
200
{ "series": [ { "key":"negotiation","casesCount":14,"totalBenefit":5200000,
 "winRate":0.38,"avgRoi":3.9 } ] }
```

**Example: error (RFC 9457).**
```http
403 Forbidden
Content-Type: application/problem+json
{ "type":"https://openvalue.dev/errors/insufficient-scope",
 "title":"Insufficient scope","status":403,
 "detail":"This operation requires the 'cases:write' scope.","instance":"/api/v1/business-cases",
 "requiredScope":"cases:write" }
```

**Example: validation error.**
```http
422 Unprocessable Entity
Content-Type: application/problem+json
{ "type":"https://openvalue.dev/errors/validation","title":"Validation failed","status":422,
 "detail":"1 field is invalid.","errors":[{"pointer":"/currency","detail":"Unsupported currency code."}] }
```

### MCP surface **[Our design — ME §4; mirrors + exceeds ME03]**

Server `mcp.openvalue.dev` (placeholder), mounted in-app at `/api/mcp`. Streamable HTTP + SSE (SSE `GET /api/mcp`, messages `POST /api/mcp`), matching the reference platform's transport shape [Observed/Public — ME01]. Naming: stable **snake_case** tool ids (the reference platform's real wire convention, `list_business_cases` etc. [Observed/Public — ME04]). Every tool declares its required scope; the MCP adapter enforces scope **before** calling the service.

**Tool inventory.** Columns: OpenValue tool id · required scope · the reference platform parallel + tag.

*Discovery / List / Get (read)*
| Tool | Scope | the reference platform parallel |
|---|---|---|
| `business_case_list` | `cases:read` | Find Business Cases / `list_business_cases` [Observed/Public — ME04] |
| `business_case_get` | `cases:read` | View Business Case / `get_business_case` [Observed/Public — ME05] |
| `value_framework_get` | `framework:read` | Browse Value Framework / `get_value_framework` [Observed/Public — ME05] |
| `use_case_list` | `framework:read` | (within framework) [Observed/Public — ME03] |
| `global_input_list` | `framework:read` | List Global Inputs [Observed/Public — ME03] |
| `value_hypothesis_get` | `cases:read` | `get_value_hypothesis` [Observed/Public — ME05] |
| `pipeline_analytics_get` | `analytics:read` | Pipeline Analytics / `get_pipeline_analytics` [Observed/Public — ME04] |
| `use_case_analytics_get` | `analytics:read` | Use Case Analytics / `get_use_case_analytics` [Observed/Public — ME04] |

*Create (write — the OSS wedge: real writes under a write scope)*
| Tool | Scope | the reference platform parallel |
|---|---|---|
| `create_smart_business_case` | `cases:write` | Create Smart Business Case / `create_smart_business_case` [Observed/Public — ME04] |
| `create_standalone_business_case` | `cases:write` | Create Standalone Business Case [Observed/Public — ME03] |
| `use_case_add_custom` | `cases:write` | Add Custom Use Case [Observed/Public — ME03] |

*Build / Edit (write)*
| Tool | Scope | the reference platform parallel |
|---|---|---|
| `calculation_build` | `cases:write` | Build Calculation [Observed/Public — ME03] |
| `calculation_edit` | `cases:write` | Edit Calculation [Observed/Public — ME03] |
| `scenario_edit` | `cases:write` | Edit Scenario [Observed/Public — ME03] |
| `business_case_update` | `cases:write` | Edit Business Case / Write Overview [Observed/Public — ME03] |
| `input_link_global` | `cases:write` | Link Input to Global [Observed/Public — ME03] |
| `items_rename` | `cases:write` | Rename Items / Rename Inputs [Observed/Public — ME03] |

*Measurement / Realization (write — the reference platform gates this to warehouse sync; OpenValue exposes a first-class tool)* **[Our design, exceeds Observed — ME09/ME10]**
| Tool | Scope | Note |
|---|---|---|
| `measurement_record` | `metrics:write` | Record monthly realized-value actuals on `(account, metric, period)`; no the reference platform MCP tool observed — **write access the reference platform's public surface lacks**. |
| `measurement_list` | `cases:read` | Read realized-vs-estimated series. |

*Export / Collaborate*
| Tool | Scope | the reference platform parallel |
|---|---|---|
| `export_start` | `export:write` | Export to Slides [Observed/Public — ME03] |
| `export_status` | `export:read` | Check Export Status [Observed/Public — ME03] |
| `collaborator_invite` | `collab:write` | Invite Collaborator [Observed/Public — ME03] |

**MCP resources** (read-only structured context, mirroring the reference platform's resources [Observed/Public — ME §1.2]): `value-framework://{id}`, `business-case://{id}`, `value-hypothesis://{accountId}`. Exposed via `resources/list` + `resources/read`.

**MCP prompts** (guided workflows, mirroring the reference platform's guided workflows [Observed/Public — ME §4.3]): `deal_prep`, `business_case_review`, `qbr`, `value_story`, `backfill_case`. Server-supplied prompt templates via `prompts/list` + `prompts/get`.

**Example MCP tool payloads.**
```jsonc
// business_case_list (read)
// input:
{ "query": "Acme", "status": ["active","won"], "limit": 25, "cursor": null }
// output:
{ "items": [ { "id":"bc_789","name":"Acme — Platform Consolidation","status":"active",
 "accountId":"acc_123","ownerId":"usr_9","annualBenefit":420000,
 "annualInvestment":90000,"roi":4.67,"paybackMonths":3,
 "currency":"USD","updatedAt":"2026-07-01T00:00:00Z" } ],
 "nextCursor": null }

// create_smart_business_case (write; scope cases:write)
// input:
{ "accountId":"acc_123", "useCaseIds":["uc_1","uc_2"],
 "currency":"USD", "idempotencyKey":"4b7c-..." }
// output:
{ "id":"bc_789","name":"Acme — Platform Consolidation","status":"draft",
 "totals":{"annualBenefit":420000,"annualInvestment":90000,"roi":4.67,"paybackMonths":3},
 "recommendedUseCases":[{"id":"uc_1","reason":"..."}] } // reasons from AI provider (mock-deterministic offline)

// measurement_record (write; scope metrics:write) — exceeds the reference platform
// input:
{ "accountId":"acc_123","externalMetricId":"support_tickets",
 "value":1240.0,"period":"2026-06","idempotencyKey":"m-2026-06-tickets" }
// output:
{ "measurementId":"meas_55","period":"2026-06","value":1240.0,"appliedToScenario":"vrs_9" }

// insufficient-scope tool error
{ "isError": true,
 "content": [ { "type":"text",
 "text":"insufficient_scope: 'create_smart_business_case' requires 'cases:write'." } ] }
```

### OAuth endpoints
- `GET /.well-known/oauth-authorization-server` — RFC 8414 metadata (authorization_endpoint, token_endpoint, registration_endpoint, scopes_supported, code_challenge_methods_supported: `["S256"]`).
- `POST /api/oauth/register` — RFC 7591 dynamic client registration (returns `client_id`, optional `client_secret`).
- `GET /api/oauth/authorize` — consent screen, PKCE challenge captured, per-scope checkboxes (writes default-off).
- `POST /api/oauth/token` — authorization_code + refresh_token grants; rotates refresh, detects reuse (revokes family + all descendant access tokens).

### Webhooks (outbound) **[Our design — ME §8; the reference platform has none documented, ME15/ME §8]**
- Subscribe: `POST /api/v1/webhooks { url, events:[...], secret }` (scope `webhooks:admin`).
- Delivery: signed `POST` with `OpenValue-Signature: t=<ts>,v1=<hmac-sha256>` over `t.body`; replay window 5 min; at-least-once; exponential backoff (attempts at 0s, 30s, 2m, 10m, 1h); dead-letter after 6 attempts. SSRF-guarded target (SR10).
- Event types: `business_case.created | updated | status_changed | won | lost`, `calculation.updated`, `export.completed`, `collaborator.invited`, `account.metric_ingested`, `value_realization.milestone_reached`, `mcp_connection.changed`.
- Payload: `{ "id","type","createdAt","actor":{"userId"},"data":{...},"workspaceId" }`.

### Inbound BYOM **[Our design, parallels Observed — ME06, ME §7]**
- `POST /api/v1/mcp-connections` (scope `mcp:admin`) with `{ url, authType: none|api_key|oauth2, apiKey?,... }`.
- Auth modes mirror the reference platform: **None** (org-shared), **API-Key** (org-shared; sends `Authorization: Bearer <key>` + `X-API-Key: <key>`), **OAuth2** (per-user; RFC 8414 discovery + RFC 7591 dynamic registration; callback `https://app.openvalue.dev/mcp/oauth/callback`; auto-refresh + one retry on 401). Protocol version `2024-11-05`. **[Observed/Public parallel — ME06]**
- Registration and every subsequent call go through the SSRF guard (SR10). Secrets encrypted at rest, injected server-side per request, never returned to the browser. External tools surface only to OpenValue's research-agent context, behind an admin allowlist + per-tool consent, with a full audit trail of connection changes. **[Our design, parallels Observed — ME06, ME §7]**

## UI implications

Mostly a backend spec; minimal UI (other specs own the app shell). Required screens: **[Our design]**
1. **Developer settings** — list/create machine PATs (scope checkboxes, writes off by default), rotate/revoke; show token once.
2. **OAuth consent screen** — client name, requested scopes as individual toggles (write/admin unchecked), Allow/Deny.
3. **Webhooks admin** — add endpoint, pick events, view recent deliveries + retry/dead-letter status, reveal-once signing secret.
4. **BYOM admin** — add MCP server (url + auth mode), consent/allowlist per external tool, enable toggle, connection audit trail.
5. **Audit log viewer** — filter by actor/tool/scope/outcome/date; expand a row to see before/after diff.
6. **API docs** — render `/api/v1/openapi.json` (embed a lightweight viewer; no external CDN — inline the renderer).

## Test plan (Vitest)

**Contract/unit**
- Cursor pagination returns stable, non-overlapping pages under concurrent inserts; opaque cursor round-trips.
- Idempotency: identical `Idempotency-Key` replays return the stored response and create exactly one row; different key creates a second.
- RFC 9457 shape asserted for 400/403/404/409/422/429.
- OpenAPI document validates against OpenAPI 3.1 schema; every REST route is present.

**AuthZ / scopes (the wedge)**
- Read tool with only `cases:read` succeeds; write tool with only `cases:read` returns `insufficient_scope` naming `cases:write` (REST 403 + MCP tool error).
- Cross-workspace object id returns 404, never 403 (no existence oracle).
- Refresh-token reuse detection: replaying a rotated refresh token revokes the whole family; subsequent access-token use fails.
- PKCE: token exchange fails without a matching S256 verifier.
- Token past `hardExpiresAt` (90d) is rejected even if idle window is fresh.

**MCP**
- `tools/list` returns the full versioned inventory with correct `requiredScope` per tool; snake_case ids stable.
- `create_smart_business_case` in mock mode returns deterministic recommended use cases (seeded).
- `measurement_record` writes a measurement and links it to the realization scenario; second call with same `idempotencyKey` is a no-op returning the same id.
- `resources/read` for `business-case://{id}` returns read-only context; `prompts/get` for `deal_prep` returns a template.

**Webhooks**
- HMAC signature verifies with the stored secret; tampered body fails.
- Retry schedule advances on failure; delivery goes `dead` after 6 attempts.
- Replaying a delivery outside the 5-min window is rejected by the (reference) verifier.

**SSRF (mandatory, per SR10)**
- BYOM/webhook targets rejected for: `http://` (non-TLS), `http://169.254.169.254`, `http://10.0.0.1`, `http://localhost`, `http://[::1]`, a DNS name resolving to a private IP, and a redirect from public→private.
- Resolve-then-connect pinning: a host that resolves public at check time but private at connect time is blocked (rebind simulation with a stubbed resolver).

**Audit**
- Every write produces exactly one `AuditEvent` with actor = acting user, before/after diff populated, and a valid hash chain (`hash == H(prevHash + canonical(event))`); a tampered middle event breaks verification.

**End-to-end (mock mode, offline)**
- `npm run db:setup && npm run seed && npm run dev`, then: obtain PAT → create case via REST → read it via MCP → record a measurement via MCP → receive `business_case.created` + `account.metric_ingested` webhooks at a local sink → audit log shows all actions. No network egress.

## Risks

1. **Scope sprawl vs usability.** Too many scopes deters adoption; too few repeats the reference platform's coarse-`read` mistake [Observed/Public — ME13]. *Mitigation:* families (`cases:*`, `framework:*`) + a consent screen that groups them; `admin:*` superset for internal tools.
2. **MCP spec churn.** The SDK/protocol evolves; BYOM peers may speak the older `2024-11-05`. *Mitigation:* pin server to a tested SDK version, advertise `server.version`, negotiate protocol version per session, keep BYOM on the observed `2024-11-05` default. **[Observed/Public — ME06]**
3. **SSRF is high-severity and easy to regress.** *Mitigation:* single shared `safeFetch` used by BYOM + webhooks + any future fetch; SSRF regression suite in CI; resolve-then-connect pinning.
4. **Idempotency + async jobs.** Retries around export/metric jobs can double-enqueue. *Mitigation:* idempotency key covers the enqueue, not just the HTTP response; job dedupe on `(workspace, key)`.
5. **In-process rate limiter/scheduler won't survive multi-instance Postgres.** *Mitigation:* document the swap (Redis limiter, durable queue) as the Postgres production step; keep interfaces abstract.
6. **Write tools + agents = destructive automation.** Exposing more writes than the reference platform raises blast radius. *Mitigation:* writes default-off in scopes; high-impact tools (`collaborator_invite`, `export_start`, BYOM connect) excluded from any autonomous/no-confirm path (security spec's non-bypassable draft-then-approve applies); idempotency prevents retry duplication. **[Our design — dossier §9, §15]**
7. **Prisma `Json`/enum portability.** SQLite lacks native JSONB/enums. *Mitigation:* `Json` columns + app-level union types + string enums; a `db:check` script asserts no SQLite-only features; documented Postgres switch (change `provider`, run migrations, enable RLS).

## Dependencies

- `@modelcontextprotocol/sdk` (MCP server, HTTP + SSE transport).
- Next.js 15 App Router route handlers; `zod` for input validation + OpenAPI generation (`zod-to-openapi`).
- Prisma + SQLite (demo) / Postgres (prod).
- `jose` (JWT/JWK if needed) + Node `crypto` for PKCE/HMAC/hash-chain.
- AI provider abstraction `src/server/ai/provider.ts` (MockProvider default; AnthropicProvider when `ANTHROPIC_API_KEY` set) — shared with other specs.
- In-process scheduler abstraction `src/server/jobs/scheduler.ts` (shared).
- **Depends on** data-model spec (business case/framework/measurement models) and security spec (tenant isolation, RBAC `can()`, audit hash-chain conventions). This spec provides the API/MCP/event contracts; those specs provide the storage + authz primitives.

## MVP version

- REST: business-cases (CRUD + list/cursor), scenarios, calculations, global-inputs (read + create), accounts + metrics ingest, analytics pipeline + use-cases (read), exports (mock async), webhooks CRUD, mcp-connections CRUD, audit read, `openapi.json`.
- MCP: all read tools + core write tools (`create_smart_business_case`, `create_standalone_business_case`, `business_case_update`, `calculation_build`/`edit`, `scenario_edit`, `measurement_record`, `export_start`/`status`, `collaborator_invite`); 3 resources; 5 prompts.
- OAuth2 + PKCE + dynamic registration + discovery; granular scopes; machine PATs; idempotency; RFC 9457 errors; in-process rate limiter.
- Outbound webhooks with HMAC + retry + dead-letter.
- Inbound BYOM with all three auth modes + SSRF guard.
- Append-only hash-chained audit log.
- Full offline mock mode; deterministic seed; `npm run dev` end-to-end.

## Ambitious version

- **JSON/CSV bulk export API** and streaming exports (fills the reference platform's file-export gap [Observed/Public — ME10]). **[Open-source extension]**
- **GraphQL gateway** over the same service layer for flexible reads.
- **Fine-grained per-object token scoping** (a token limited to specific business-case ids).
- **Webhook event replay + a signed event log endpoint** for at-least-once consumers to backfill.
- **MCP tool capability tiers** (per-client allowlists), done explicitly and versioned — turning the reference platform's ambiguous "7 vs 23 tools" into a documented feature. **[Our design — ME §1.3]**
- **BYOM per-tool policy engine** (rate/PII redaction/allowlist per external tool) and OAuth2 dynamic-registration for inbound peers.
- **OpenAPI-driven typed SDKs** (TS + Python) generated in CI.
- Redis-backed distributed rate limiter + durable job queue for multi-instance Postgres.

## Open-source extension opportunities

1. **Everything-is-a-tool from day one** — the MCP server exposes every operation; schemas are public and forkable; supports self-hosted OAuth and local/no-auth modes for air-gapped deployments (the reference platform's MCP is beta, access-gated [Observed/Public — ME01]). **[Open-source extension — dossier §10]**
2. **Real WRITE access under proper scopes** — the wedge: OpenValue ships first-class write + measurement tools that the reference platform's single-`read` public scope under-exposes, with granular default-off write scopes. **[Open-source extension — ME §6, ME13]**
3. **Documented public REST API + OpenAPI 3.1** — the surface the reference platform's public docs lack. **[Open-source extension — ME15]**
4. **Outbound webhooks / event bus** — absent from the reference platform's docs; enables event-driven ecosystems without polling. **[Open-source extension — ME §8]**
5. **Portable value IP** — MCP schemas + framework-as-code + JSON export mean no lock-in; the value graph can leave (or never leave) the customer's boundary. **[Open-source extension — dossier §16]**
6. **Self-hostable BYOM + SSRF-safe egress** as a security selling point ("your credentials and revenue data never leave your boundary"). **[Open-source extension — dossier §11, §15]**
7. **Community connector + MCP-tool plugin interface** — third parties publish tools/connectors as independent packages against a stable contract. **[Open-source extension — dossier §11]**
