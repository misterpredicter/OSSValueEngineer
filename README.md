# OpenValue

**OpenValue is an open-source Value Intelligence platform.** It gives revenue and customer teams
one place to build a defensible business case, share it with a buyer, and then prove the value
actually landed — the full **framework → business case → value hypothesis → share → realization →
analytics** loop, with an AI value engineer and a first-class agent (MCP) surface.

It runs end-to-end **offline, with no API keys, from one command**. The demo, the tests, and the
docs are all backed by the same deterministic seed, so nothing you read here can drift from what
the code does.

> **Clean-room.** OpenValue is an original implementation informed only by publicly documented
> behavior of the value-management category. It contains no third-party product's code, copy,
> brand, or pixels. All names and data in the demo (Northwind Analytics, Contoso, Fabrikam,
> Adventure Works) are fictional.

---

## One-command boot

```bash
npm install && npm run db:setup && npm run seed && npm run dev
```

- `npm install` — dependencies (no native builds, no external services).
- `npm run db:setup` — `prisma db push` against local SQLite + `prisma generate`.
- `npm run seed` — builds the deterministic **Northwind Analytics** demo workspace (below).
- `npm run dev` — Next.js dev server on <http://localhost:3000>.

For the fastest look, boot with **dev auto-login** so you land straight in the seeded workspace as
its admin (no login screen):

```bash
OPENVALUE_DEV_AUTOLOGIN=1 npm run dev
```

The seed writes the **Northwind Analytics** workspace first, so its owner
(`admin@northwind.example`) is exactly the identity dev auto-login resolves to.

---

## What the seed contains

`npm run seed` is deterministic (fixed clock at `2026-07-01`, seeded ids). Running it twice against
a fresh database produces **byte-identical row hashes** — it prints the canonical hash so you can
verify. It builds:

- **1 value framework** with an ROI guardrail (min **3x** / max **15x**), one shared **GlobalInput**
 ("Fully-loaded hourly cost"), and **use cases across cost / revenue / risk**, each with a real
 typed-inputs → subtotal → total calculation. One extra use case is a **non-monetary linked
 calculation** that exercises the linked-input dependency graph.
- **3 accounts + 3 opportunities** (Contoso, Fabrikam, Adventure Works) with CRM-shaped fields.
- **3 business cases at different lifecycle stages:**
 1. **Pre-sale, open** — Contoso, with a value hypothesis, use-case cards, an investment, live ROI,
 and a shared link (email-verify stub).
 2. **Closed-won, early realization *below* estimate** — Fabrikam, converted calc + a few months of
 measurements running under the projection.
 3. **Mature realization *at/above* estimate** — Adventure Works, with **6 months of monthly
 measurements** (`YYYY-MM`, one dip then recovery), a full value summary, and milestones.
- **A populated analytics read model** (`BusinessCaseSummary` rows) so the default analytics view
 (`DEFAULT_ANALYTICS_VIEW`) is non-empty offline.
- **A small second tenant (Globex)** for cross-tenant probe tests.

---

## Demo walkthrough

The full click-through is in [`docs/demo-walkthrough.md`](docs/demo-walkthrough.md). In short, with
`OPENVALUE_DEV_AUTOLOGIN=1 npm run dev`:

1. **Framework** (`/framework`) — the ROI guardrail, the shared global input with its "used by N use
 cases" impact, and the typed formula builder.
2. **Case** (`/` → *Contoso Platform Expansion*) — use-case cards snapshotted from the framework,
 editable inputs, and ROI/payback recomputing live.
3. **Value hypothesis** — the AI value engineer's deterministic priorities / challenges / future
 state, generated offline.
4. **Share** (`/share/{token}`) — the external present view. Internal signals (the guardrail flag,
 ROI, investment, notes) are **redacted server-side** and never reach the buyer.
5. **Realization** — Adventure Works: the converted calc, six months of measurements, and the
 realized-vs-estimated value summary.
6. **Analytics** (`/analytics`) — portfolio benefit, pipeline by stage, and win-rate by use case,
 all from the seeded read model.

---

## Mock mode (AI) and how to enable real Anthropic

OpenValue's AI value engineer sits behind a provider abstraction with an **offline MockProvider as
the default**:

- With **no `ANTHROPIC_API_KEY`**, the app selects the deterministic `MockProvider`. Every AI value
 is a pure function of a normalized request signature — no network, no `Date.now()`, no
 `Math.random()`. This is what backs the golden-path demo and the whole test suite.
- To use the real model, set an Anthropic key and (optionally) force the provider:

 ```bash
 export ANTHROPIC_API_KEY="sk-ant-..."
 export OPENVALUE_AI_PROVIDER="anthropic" # defaults to anthropic when a key is present, else mock
 ```

Either way the AI can only ever **stage** writes: every AI mutation runs as a `dryRun` producing a
`ProposedChange`, which the user approves before it is applied (and can undo). Unsourced values are
rejected before an approval card ever renders.

---

## Running the tests

```bash
npm test # full Vitest suite (unit + integration + golden-path e2e)
npm run typecheck # tsc --noEmit
npm run db:check # schema portability + "no eval / no SQLite-only feature" gates
npm run lint # eslint (incl. the raw-Prisma import ban outside src/server/db/)
```

The golden-path end-to-end test (`tests/golden-path.e2e.test.ts`) drives the entire spine through
the service layer, asserts the realized-to-date figure to the minor unit, asserts the external
share DTO leaks no internal fields, and asserts the seed is deterministic — all offline, no keys.

---

## Architecture overview

Single **Next.js 15 App Router** app (UI + REST + MCP + agent + external share in one process),
**Prisma on SQLite** for the runnable demo (Postgres-portable schema), **React 19**, **Vitest**.

```
src/
 app/ Next routes + UI, /api/v1 (REST), /api/mcp, /api/agent, /share/{token}
 server/
 db/ TenantRepo — the ONLY module allowed to touch raw Prisma
 auth/ AuthContext, can(), PAT/session/TOTP, redaction, SSO/SCIM stubs
 audit/ append-only, hash-chained AuditEvent + verifyChain
 events/ DomainEvent outbox + dispatcher + handlers (summary, value-summary, webhook)
 formula/ tokenizer → parser → AST → validator (cycle detection) → evaluator (never eval)
 valuation/ annualBenefit / roi / payback / guardrailFlag / realizedToDate (minor units)
 services/ THE service layer — the single writer + authorization + audit choke point
 ai/ AiProvider, MockProvider, AnthropicProvider seam, retriever, orchestrator
 integrations/ mock CRM + warehouse connectors, safeFetch SSRF guard
 mcp/, rest/ thin transport adapters over the services
 components/ in-house React primitives + composites
 lib/ pure utils (money minor-units, YYYY-MM dates, ids, clock, canonicalize)
prisma/seed/ the deterministic Northwind seed (this workstream)
```

**The load-bearing invariant: the service layer is the only writer.** UI handlers, REST, MCP tools,
and the AI agent are all thin adapters that build an `AuthContext` and call the same
`src/server/services/*` functions. Every mutation runs one pipeline —
`authorize (can()) → validate (Zod) → mutate (TenantRepo transaction) → emit DomainEvent → write
AuditEvent`. Only `TenantRepo` imports the raw Prisma client (enforced by ESLint + `db:check`);
it stamps `workspaceId` on writes and scopes it on reads, and a cross-tenant id returns **404, never
403**. Money is integer **minor units** everywhere; formulas are stored as an **AST** and never
`eval`'d; the AI runs deterministically in mock mode.

### More docs

- [`docs/demo-walkthrough.md`](docs/demo-walkthrough.md) — the click-through, step by step.
- [`docs/implementation-blueprint.md`](docs/implementation-blueprint.md) — the canonical build
 contract (architecture, schema, resolved design conflicts).
- [`docs/coding-backlog.md`](docs/coding-backlog.md) — the 12 workstreams and the release gate.
- [`docs/postgres-switch.md`](docs/postgres-switch.md) — one provider change to move to Postgres.
- [`docs/warehouse-view-contract.md`](docs/warehouse-view-contract.md) — the metric-ingest row
 contract for warehouse connectors.
- [`docs/trust/`](docs/trust/) — data-processing shape, subprocessor list, and no-training
 statement.
