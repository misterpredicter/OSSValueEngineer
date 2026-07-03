# OpenValue Architecture (as built)

This document describes the system as it exists in `src/`, not as the specs proposed it.
Where the build resolved a spec conflict, the resolution is noted; where a capability is an
intentional MVP stub, it is called out (the full stub-vs-real table is blueprint §B.10).
Evidence tags on category behavior follow the convention
`[Observed/Public]` / `[Inferred]` / `[Our design]` / `[Open-source extension]`.

## 1. Shape: one Next.js process

OpenValue is a single Next.js (App Router, React 19) application. One process serves every
surface:

- **UI** — server/client components under `src/app/(internal)/**` (business-case builder,
 framework editor, realization, analytics, settings) plus the public `src/app/share/**` and
 `src/app/login`.
- **REST** — `src/app/api/v1/**` (`/api/v1/business-cases`, `/scenarios/[id]/measurements`,
 `/webhooks`, `/openapi.json`, `.../export`, …), with OAuth2 token/authorize under
 `src/app/api/oauth/**`, session auth under `src/app/api/auth/**`, and SCIM under
 `src/app/api/scim/**`.
- **MCP** — `src/app/api/mcp/route.ts`, a JSON-RPC-over-HTTP endpoint.
- **Agent** — `src/app/api/agent/**` (sessions, messages, changes approve/reject, undo).
- **Share** — `src/app/api/share/[token]/**` (guest present + email verify).

There is no separate backend service, message broker, or worker process. Background work runs
in-process (see §7). This is a deliberate MVP posture (blueprint R14): the seams are abstract
so a durable queue and multi-instance Postgres can replace the internals later without touching
callers.

## 2. The load-bearing invariant

> **`src/server/services/*` is the only writer. The five surfaces are thin adapters that build
> an `AuthContext` at the boundary and call a service. Nothing downstream re-derives identity,
> and nothing outside `src/server/db/` touches raw Prisma.**

Everything else in this document is machinery that makes that sentence true and keeps it true.

### 2.1 The transport adapter contract

Each surface does the same three things and nothing more:

1. Resolve the request to an `AuthContext` via `buildAuthContext(req, via, deps)`
 (`src/server/auth/context.ts`). `via` is one of the `Surface` values
 `"ui" | "rest" | "mcp" | "agent" | "sync" | "seed"` and is recorded in the audit trail.
2. Enforce transport-level scope where applicable (REST `requireScope`, MCP per-tool scope).
3. Call a service function from the `src/server/services` barrel, passing the `AuthContext`
 explicitly.

`buildAuthContext` is the **one** place a credential becomes identity. It reads only the opaque
credential (Bearer PAT/OAuth token, then session cookie, then opt-in dev auto-login) and derives
the tenant key, principal, org role, team ids, scopes, and ACL grants **from the server-side row
the credential resolves to**. Client-supplied `X-Workspace-Id`, `role`, `ownerId`, `isAdmin`, or
body fields are never consulted — the "forged-header immunity" acceptance criterion. Guest share
links get a narrower context from `buildGuestContext` (viewer role, a single object grant for the
shared case, no org-role base grant).

Concrete adapters:
- `src/app/api/v1/business-cases/route.ts` — `restContext(req)` → `requireScope` → `can(...)` →
 service. POST wraps the service call in `withIdempotency`.
- `src/app/api/mcp/route.ts` — `buildAuthContext(req, "mcp", …)`, then `handleJsonRpc` enforces
 per-tool scope before the service call (blueprint R12, the observed MCP weakness this design
 closes).
- `src/app/api/agent/_shared.ts` — `contextFromRequest` builds an `agent`-surface context; the
 agent calls the same services as everyone else.
- `src/app/api/share/[token]/present/route.ts` — no org session; the token itself is the proof,
 and the service returns a server-built redacted DTO.

### 2.2 `TenantRepo` — the sole raw-Prisma writer

`src/server/db/client.ts` is the only module that imports `@prisma/client` and holds the
singleton client. `src/server/db/tenantRepo.ts` is the only module (besides `client.ts`) that
touches those Prisma delegates. Every service reaches the database through a `TenantRepo`.

`TenantRepo` is the tenant-scoping choke point:
- Reads on tenant-scoped models inject `where: { workspaceId }`.
- Writes stamp `workspaceId` server-side; a `workspaceId` in the caller's `data` is overwritten,
 never trusted.
- `updateById` / `deleteById` first prove the row belongs to the caller's workspace
 (`findByIdOrThrow`); a cross-tenant id resolves to **404-not-found**, never 403 — no existence
 oracle.
- A `TENANT_MODELS` allowlist gates which models may use the workspace-scoped methods. Parent-keyed
 child tables (Subtotal, Phase, InvestmentFee, WebhookDelivery, …) have no `workspaceId` column
 and go through the `*Child` helpers; the service is responsible for having proven the parent's
 tenancy first.
- The Prisma-delegate dispatch uses a single centralized structural cast inside this module (the
 sanctioned place); callers never see `any`.

`transaction(fn)` runs `fn` with a repo bound to a Prisma interactive-transaction client, so a
service's whole mutation (rows + `DomainEvent` + `AuditEvent`) commits or rolls back atomically.
If called on a repo that is already transactional, it simply runs inline.

### 2.3 The mutation kernel — `runMutation`

`src/server/services/kernel.ts` is the single implementation of the write pipeline every service
mutation runs through, in this exact order:

```
authorize can(ctx, permission, object) → ForbiddenError (+ audited denial) on fail
validate schema.safeParse(rawArgs) → ValidationError on fail
── inside one TenantRepo.transaction ──────────────────────────────
mutate spec.mutate(tx, args, rt) → rows + events + audit refs
emit tx.create("DomainEvent", …) → one row per event, dispatched:false
audit rt.audit.write(tx, …) → AuditEvent, same tx
── commit ─────────────────────────────────────────────────────────
return spec.result
```

Reads do **not** go through the kernel; they call `can()` plus a redacting serializer directly.

Two properties worth calling out:
- **`dryRun`** executes the real mutation inside the transaction (computing real effects and
 events), then throws an internal `DryRunRollback` sentinel to roll it back and returns a
 `ProposedChange` instead of persisting. This is the seam the agent stages writes through:
 the kernel supplies the forward diff + warnings; the agent enriches it with the inverse command
 and provenance.
- **Authorization denials are audited** on a best-effort basis outside the aborted mutation
 transaction, so a forbidden attempt still leaves a trail.

A service like `businessCaseService.createBusinessCase` supplies the `AuthContext`, the required
`Permission`, the target `AuthzObject`, an audit action string, a Zod schema, and a `mutate`
callback; the kernel does the rest.

### 2.4 How the invariant is enforced (not just asserted)

- **ESLint** (`.eslintrc.json`): `no-restricted-imports` bans importing `@prisma/client` (and the
 raw `server/db/client` module) anywhere except `src/server/db/**`. It also bans `Date.now()` /
 `Math.random()` in domain code (determinism) and the `Function` constructor / `eval`
 (formula-engine safety).
- **`db:check`** (`scripts/db-check.ts`, run in CI): greps all of `src/` for `eval(`,
 `new Function(`, and `vm` usage (must be zero), and asserts schema portability (see §8).
- **The runtime**: services never construct a repo or a clock ad hoc. They read the ambient
 `ServiceRuntime` (`src/server/services/runtime.ts`) — `{ repo, clock, idGen, audit }` — via
 `getRuntime()`. Tests and the seed call `configureRuntime` to inject a fixed clock and seeded
 id generator for determinism.

## 3. Module map (`src/`)

```
src/
 instrumentation.ts Next.js startup hook → bootstrapApp() (Node runtime only)
 app/
 (internal)/ authed UI: cases, framework, realization, analytics, settings
 api/
 v1/ REST: business-cases, scenarios/*, webhooks, openapi.json, export
 mcp/route.ts MCP JSON-RPC endpoint
 agent/ agent sessions, messages, changes approve/reject, undo
 share/[token]/ guest present + email verify
 oauth/ auth/ scim/ OAuth2 token/authorize, session login/logout, SCIM Users
 share/ login/ public pages
 components/ React UI (case, framework, realization, analytics, agent, formula, ui)
 lib/ clock, ids, money (Int minor units), dates, canonicalize (pure)
 server/
 auth/ buildAuthContext, can()/ACL, sessions, tokens, TOTP, SSO/SCIM stubs
 db/ client.ts (sole raw Prisma) + tenantRepo.ts (sole scoped writer)
 services/ THE ONLY WRITERS: kernel, runtime + one file per domain area
 events/ DomainEvent outbox core + handlers/ (summary, valueSummary, webhook)
 formula/ pure formula engine: tokenizer→parser→AST→validate→evaluate→render
 valuation/ pure ROI/realized-value math over minor-unit DTOs
 jobs/scheduler.ts in-process scheduler (the only background-job seam)
 ai/ AiProvider abstraction, mock/anthropic providers, VE orchestrator
 integrations/ mock CRM/warehouse connectors, CSV, sync scheduler
 mcp/ JSON-RPC server, tool/resource/prompt catalog, scope-checked adapter
 rest/ respond/context, scopes, pagination, idempotency, oauth, openapi
 net/ safeFetch (SSRF-guarded), ipRanges
 audit/ AuditWriter (hash-chained AuditEvent)
 bootstrap.ts wires handlers + starts background loops, once per process
```

## 4. Formula and valuation engine boundary

The valuation math lives in two pure, framework-free modules and is deliberately walled off from
persistence and identity:

- **`src/server/formula/`** — a tree-walking expression engine. Pipeline:
 `tokenize → parse → AST`, `validateAst`/`validateCalc` (structural + reference + cycle detection
 + a distribution gate), `evaluate`/`evaluateCalc` (memoized, with depth/node/op/timeout caps),
 and `render`/`renderPlainLanguage` for human strings and value trails. The **AST is the only
 stored and evaluated form** — display strings are derived and never re-parsed. There is no
 `eval`, no `Function`, no `vm` anywhere (enforced by ESLint and `db:check`; blueprint R2).
- **`src/server/valuation/`** — pure functions over minor-unit money DTOs: `computeValuation`,
 `roiMultiple`, `paybackMonths`, `annualInvestmentMinor`, plus realized-value roll-ups
 (`resolveCarryForward`, `realizedToDateMinor`). Money is always `Int` minor units; rounding
 happens at the serializer (blueprint R10). `guardrailFlag` is computed here but is marked
 **internal-only and must never be serialized externally** (blueprint R6).

Services call these engines; the engines call nothing back. This is what lets the valuation math
be snapshot-tested as a corpus and keeps the demo deterministic (blueprint R13). `[Our design]`

## 5. DomainEvent outbox and handlers

State changes propagate through a transactional outbox, not direct calls:

1. In the mutation transaction, the kernel writes `DomainEvent` rows with `dispatched: false`
 (§2.3). The event is durable before any side effect runs.
2. A background sweep (`startOutboxDispatcher`, `src/server/events/outbox.ts`) reads undispatched
 events per workspace, oldest first, runs every registered handler for the event type, and marks
 the event `dispatched: true` **only if all handlers succeeded**. A failing handler leaves the
 event for the next sweep — at-least-once, so handlers must be idempotent.

The handler registry (`registerDomainEventHandler`) is module-global and additive; `"*"` handlers
see every event type. Three handlers are registered at boot (`src/server/events/handlers/`):

- **Summary rebuild** (`summary.ts`) — on any event that can change a case's economics
 (`business_case.*`, `scenario.*`, `card.*`, `calculation.*`, `investment.set`,
 `measurement.recorded`, `value_summary.recomputed`), it resolves the affected `businessCaseId`
 by walking the domain graph, then rebuilds that one case's `BusinessCaseSummary` projection from
 scratch via `analyticsService.rebuildBusinessCaseSummary`. The summary is a projection written
 **only** here, never hand-set on a mutation path — so it is self-healing and order-independent
 (blueprint R11).
- **Value-summary recompute** (`valueSummary.ts`) — on `measurement.recorded`,
 `calculation.converted`, `realization.opened`, it resolves the affected **realization** scenario
 and calls `recomputeValueSummary` under a `systemContext(workspaceId, "sync")`. Services never
 recompute realized value inline; they emit an event and this handler rolls it up once per sweep.
- **Webhook fan-out** (`webhook.ts`) — a `"*"` handler enqueues one `WebhookDelivery` row per
 active subscribed endpoint (idempotent per endpoint+event). A separate scheduler sweep,
 `processWebhookDeliveries`, signs each payload with HMAC-SHA256 over the canonical body, sends it
 via an **injected** `WebhookSender`, and advances the row: `delivered` on 2xx, else `retrying`
 with exponential backoff (`BACKOFF_MS`), finally `dead_letter` after `MAX_ATTEMPTS = 6`. The
 sender is injected (production wires the SSRF-guarded `safeFetch`; tests inject a stub).

## 6. Startup wiring: `bootstrap.ts` + `instrumentation.ts`

Handlers and background loops are wired **once per process**:

- `src/instrumentation.ts` is Next.js's startup hook. It dynamically imports and calls
 `bootstrapApp()` **only** when `process.env.NEXT_RUNTIME === "nodejs"`, so nothing runs in the
 edge or browser bundle.
- `src/server/bootstrap.ts#bootstrapApp()` is guarded by a module-global `started` flag (idempotent
 across Next dev HMR and multiple route entries). It registers the three DomainEvent handlers,
 starts the outbox dispatcher, starts the webhook-delivery sweep (every 2s), and starts the
 integration sync scheduler. A missing or errored connector is caught so it never crashes boot.

## 7. Background scheduler

`src/server/jobs/scheduler.ts` is the **only** background-job seam in the MVP — no Redis, no
external queue. `createScheduler()` supports fire-and-forget `enqueue`, recurring
`setIntervalJob` (timers are `unref`'d so they never keep the process alive), and an awaitable
`drain()` so tests can deterministically wait for pending work to settle. Errors route to
`onError` and never throw across the async boundary. The interface is intentionally abstract so a
durable queue can replace it for multi-instance Postgres (blueprint R14).

## 8. SQLite now, Postgres-portable

The Prisma datasource is `sqlite` today. Portability to Postgres is a guarded invariant, not a
hope: `scripts/db-check.ts` fails CI if `prisma/schema.prisma` uses any non-portable feature —
`@db.*` native type attributes, native `enum` blocks, scalar list fields (`Type[]`), or
non-portable scalars (`Decimal`, `BigInt`, `Bytes`, `Unsupported`) — and verifies that any model
indexing `workspaceId` also declares the field. Money is stored as `Int` minor units precisely so
the same schema behaves identically on both engines; `Decimal` is documented as the Postgres
production choice. Postgres RLS DDL is shipped but not run on SQLite (blueprint §B.10). Multi-tenant
isolation therefore rests on `TenantRepo` today, with RLS as defense-in-depth on Postgres later.

## 9. AI provider abstraction (mock by default)

The agent talks to an `AiProvider` interface (`src/server/ai/provider.ts`,
`selectValueEngineerProvider` in `select.ts`), never a hard-coded vendor:

- `resolveProviderName(env)` returns `mock | anthropic | local`. Explicit selection is via
 `OPENVALUE_AI_PROVIDER`; with no explicit choice the default is `anthropic` only when
 `ANTHROPIC_API_KEY` is present, else **`mock`** — offline-first.
- `MockProvider` is deterministic by construction (no `Date.now()`/`Math.random()`), so CI and the
 one-command demo run fully offline with `OPENVALUE_AI_PROVIDER=mock`, no key, no network.
- `AnthropicProvider` is a plain `fetch` to the Messages API (injectable `fetchImpl` for tests),
 used only when keyed. The `local` (self-hosted) provider is a seam that currently falls back to
 mock.

This is the MVP posture from blueprint §B.10: mock-first, real Anthropic when keyed. `[Our design]`

## 10. Request flow for a mutation (ASCII)

```
 client
 │ POST /api/v1/business-cases (Bearer PAT, Idempotency-Key)
 ▼
┌──────────────────────────────────────────────────────────────────────┐
│ TRANSPORT ADAPTER (src/app/api/v1/business-cases/route.ts) │
│ restContext(req) ─▶ buildAuthContext() (auth/context.ts) │
│ identity ONLY from the token row; no header/body trust │
│ requireScope(ctx, "cases:write") │
│ withIdempotency(...) ─▶ createBusinessCase(ctx, body) │
└───────────────────────────────┬──────────────────────────────────────┘
 ▼
┌──────────────────────────────────────────────────────────────────────┐
│ SERVICE (services/businessCaseService.ts) → runMutation (kernel.ts) │
│ │
│ 1. authorize can(ctx, "edit", object) ── fail ▶ 403 + audit │
│ 2. validate zod.safeParse(rawArgs) ── fail ▶ 422 │
│ 3. TenantRepo.transaction { │
│ 4. mutate tx.create/update (workspaceId stamped server-side)│
│ 5. emit tx.create("DomainEvent", dispatched:false) │
│ 6. audit audit.write(tx,...) (hash-chained) │
│ } ── commit or roll back atomically │
│ (dryRun: roll back, return ProposedChange for the agent) │
└───────────────────────────────┬──────────────────────────────────────┘
 │ returns result → 201 to client
 ▼ (later, async)
┌──────────────────────────────────────────────────────────────────────┐
│ OUTBOX SWEEP (events/outbox.ts, on jobs/scheduler.ts) │
│ read DomainEvent{dispatched:false} oldest-first │
│ run handlers ─▶ summary rebuild · value-summary recompute · │
│ webhook fan-out (→ HMAC delivery sweep) │
│ all handlers ok ▶ mark dispatched:true (else retry next sweep) │
└──────────────────────────────────────────────────────────────────────┘
```

## 11. What is stubbed (pointers)

Intentional MVP stubs, per blueprint §B.10: SSO (OIDC/SAML) and SCIM validate against fixtures
(real IdP is EE); CRM/warehouse connectors are fixture-backed mocks with real adapters marked
`NotImplemented`; export is real for JSON/CSV/MD/PDF-print/Present but slides/PPTX return a stubbed
job (`{status:"stubbed"}`); BYOM registration + admin UI + SSRF guard are real but external calls
are disabled by default; embeddings/web-research and multi-currency FX conversion are deferred;
the analytics NL text-to-SQL agent is deferred (seeded views + tiles are real). Where a service
returns a stub, it says so at the call site.
