# OpenValue — Final Program Report

An original, open-source **Value Intelligence** platform: value frameworks, ROI calculations,
business cases, AI-assisted value hypotheses, pre-sale estimation, post-sale value realization with
actuals, analytics, CRM/warehouse ingestion abstractions, MCP/API access, and governance —
clean-room, informed by public research on the category (the reference platform) without copying its code, copy,
brand, or pixels.

Repo: `~/Claude/Projects/openvalue`. Runs offline in one command. 346 tests, typecheck + lint
clean.

## What was built

A single Next.js 15 / TypeScript app on Prisma + SQLite (Postgres-portable), ~60 domain models,
one service layer that is the sole writer behind every surface (UI, REST, MCP, AI agent, external
share). The golden path runs end to end offline: **author a value framework → build a business
case from an opportunity → generate a value hypothesis with the AI Value Engineer → share it
externally (redacted, email-verify enforced) → close-won into value realization → convert estimates
to tracked actuals → enter monthly measurements → see realized-vs-estimated value → analytics.**

Load-bearing mechanisms (not marketing — actual code):
- **Template → instance → estimate → actual spine.** Framework use-case templates are deep-copied
 (byte-identical formula ASTs) into per-deal business cases; editing a template never retro-mutates
 existing cases (global inputs are the only by-reference exception). At close, the same case opens
 a realization scenario; a one-way conversion freezes the projection as an immutable baseline and
 turns the driver into a monthly-measured improvement metric. No re-keying between pre-sale and
 post-sale — this is the product's whole point.
- **Safe formula engine.** User/AI formulas are parsed to a restricted AST, validated (function
 allowlist, reference resolution, cycle detection, depth/node/op caps), and evaluated by a
 tree-walker. No `eval`/`Function`/`vm` anywhere. Money is integer minor units end to end.
- **Agent-native parity with governance.** Every core operation is an MCP tool over the same service
 layer as the UI, each gated by a granular, default-off write scope (improving on the observed
 read-only-scope category norm). The AI Value Engineer drafts changes that a human approves before
 they apply, with undo; every AI-suggested number carries a source or is flagged as needing input;
 untrusted transcript/CRM content is provenance-fenced.
- **Enterprise spine.** Workspace tenancy enforced in the repo layer (cross-tenant = 404),
 5-role RBAC + object ACLs + server-side field redaction, hash-chained audit with `verifyChain`,
 AES-256-GCM write-only secrets, and an `safeFetch` SSRF guard on all user-influenced outbound
 calls (webhooks, BYOM).

Deliverables in `docs/`: the product dossier, competitive analysis, differentiators/moat, and
open-source strategy; the six implementation specs + merged blueprint + coding backlog; the as-built
docs (architecture, data-model, api-spec, mcp-spec, ui-ux-spec, security-model, testing-plan); the
code-review report; known-unknowns; and the roadmap. Plus the runnable app with a deterministic seed
and golden-path e2e. (The raw source-by-source research corpus that informed the dossier is an
internal artifact and is not included in this repository.)

## What is directly supported by evidence vs inferred vs unknown

Every claim below carries an evidence tag. In short:

- **[Observed/Public]** — the highest-confidence category behavior came from the target's own public
 docs (a ~99-page docs site, fetchable as markdown): the three-stage framework→cases→realization
 model; module names (use cases, properties, ROI guardrails, scenarios, ramping, global inputs,
 value hypothesis, measurements, milestones, slide export); the integration surface (Salesforce +
 HubSpot CRM, Snowflake/BigQuery warehouse with a documented `(account, metric, period)` row
 contract, call recording, Slack, n8n, SSO/SCIM); and an MCP-first programmatic surface (hosted
 server, OAuth 2.0 + PKCE, ~20 tools, single `read` scope).
- **[Inferred]** — the UI (the app is auth-gated, so screens were reconstructed from docs prose,
 blog/customer-story imagery, and review sites, not direct observation); the domain model (derived
 from documented object/field names); and the pricing band (a single secondary source, ~$9.6K–$50K+/yr).
- **[Our design] / [Open-source extension]** — where evidence was thin or where open source can do
 better, OpenValue made explicit choices: granular default-off write scopes (vs the observed
 read-only scope), a 5-role RBAC (vs an observed two-tier model), a hash-chained audit log
 (not observed as present), workspace-as-tenant, and the specific formula function allowlist.
- **[Unknown]** — the live MCP tool schemas (beta, access-gated), exact RBAC granularity, whether an
 audit log exists, and a funding-figure discrepancy in third-party sources. All are catalogued in
 `docs/known-unknowns.md`; none block the build, and each has a documented design choice filling it.

No public source code or clean-room violation was found or used; there is no copied text, brand, or
pixels. The greenfield is genuinely original.

## What was reviewed and fixed

A six-dimension review (architecture, correctness, security, code quality, product, docs) with
adversarial verification (every finding re-checked by a skeptic reading the actual code) produced
6 verified findings: 0 blockers, 3 high, 1 medium, 2 low. The three highs and the medium were
fixed with regression tests that each fail on the pre-fix code:
- realized/estimated value was summing all totals instead of only card-visible ones (up to 2.2x
 inflation) — fixed with a shared total-selection helper both value spines now call;
- currency-typed actuals were stored 100x wrong against a minor-unit baseline — normalized at write
 time;
- conversion repointed only the primary subtotal, so some value streams silently never tracked —
 now repoints every subtotal and total;
- the `requireEmailVerify` share flag was set-but-ignored — now enforced.
The two lows (per-entity audit on CRM pull; a narrow BYOM orphan-on-partial-failure window) are
documented as known limitations per the review's own recommendation. Reading the as-built docs then
surfaced two demo-wiring gaps — the AI agent panel was built/tested but unmounted, and the nav rail
covered only two routes — both now wired.

## What remains unknown / limited (honest)

Intentional MVP stubs: real SSO/SCIM (fixture-validated stubs), real CRM/warehouse adapters (mock
connectors), slide/PPTX export (returns `stubbed`), the NL analytics agent, embeddings/vector
retrieval, KMS-backed secrets, Postgres RLS enforcement, and multi-instance job scheduling. One
residual correctness caveat: `money.ts` hardcodes exponents for 5 currencies and defaults others to
2 decimals, so an unlisted zero/three-decimal currency (JPY, KRW, BHD, KWD) with a blank driver unit
could mis-scale — fixed properly in v1. The main testing gap: the golden-path "e2e" is service-level
plus jsdom components plus a manual curl smoke, not a headless browser run.

## How to run and test

```
cd ~/Claude/Projects/openvalue
npm install
npm run db:setup
npm run seed
OPENVALUE_DEV_AUTOLOGIN=1 npm run dev # http://localhost:3000, lands in the seeded workspace
```

The seeded **Northwind Analytics** workspace has a value framework (6 use cases incl. a non-monetary
linked calc, a shared global input, an ROI guardrail), three business cases across lifecycle stages
(pre-sale open, early realization below estimate, mature realization at/above with 6 months of
measurements), and populated analytics. AI runs in deterministic **mock mode** offline; set
`ANTHROPIC_API_KEY` to use the real provider. Tests: `npm run test` (346, offline, ~10s). Full
walkthrough in `README.md` and `docs/demo-walkthrough.md`.

## Strongest next improvements

Postgres as a first-class target with the suite green against it and a durable job queue; the
complete ISO-4217 currency fix; the two deferred audit findings closed; one real CRM + one real
warehouse connector; and a Playwright golden-path e2e. Details and the v1/v2 arc in `docs/roadmap.md`.
