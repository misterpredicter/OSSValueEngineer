# OpenValue — Known Unknowns

The honest epistemics of the whole program, in one place. OpenValue is a clean-room
open-source Value Intelligence platform. Its schema and behavior were *informed by* public
research on the category (primarily the reference platform's public docs and marketing), not copied from any
source. That research had hard limits: the live application is behind auth, the MCP surface is
in beta, and several facts were only available from secondary or self-serving sources.

This document is the antidote to overclaiming. It separates three things that are easy to
conflate:

1. **Unknowns from research** — what we could *not* observe about the category behavior we
 modeled, and where OpenValue made an original design choice to fill the gap.
2. **Assumptions baked into the build** — design decisions we committed to on thin evidence.
3. **Known limitations of the build** — intentional MVP stubs, the two deferred code-review
 findings, and one correctness caveat.

Evidence tags follow the ledger convention: `[Observed/Public]` = documented category behavior;
`[Inferred]` = reasoned from evidence; `[Unknown]` = unseen/blocked; `[Our design]` /
`[Open-source extension]` = original OpenValue decisions. Sources are the master evidence ledger
(the internal research corpus, row ids `A01`–`H03`), the merged blueprint
(`docs/implementation-blueprint.md`), and the code-review report (`docs/code-review-report.md`).

---

## 1. Unknowns from research

These are gaps in what we could observe about the category we modeled. Each notes the evidence
tag and, where relevant, the `[Our design]` choice OpenValue made to fill it. None of these are
defects — they are the boundary of the clean-room research, made explicit.

### 1.1 The application UI is behind auth — UI behavior was inferred from docs prose

`the reference platform` is a login-gated SPA that returns only a page title pre-auth; `the reference platform`
is JS-rendered and returned only a tagline (ledger `A22`, `A23`, both `[Observed]` for existence,
internals `[Unknown]`). No public walkthrough video was located (`C05`, `[Unknown]`, 0.25; one
search result hallucinated a "$4B Series D" and was discarded). Consequently every UI-shaped
claim we modeled came from *documentation prose describing* the UI, never from the UI itself:

- Home list format (table vs cards), Level-of-Detail scoring UI, ROI-guardrail indicator UI,
 the framework use-case/formula-builder layout, literal app nav labels, and the per-item
 accept/reject affordance in the agent Reviews tab are all `[Unknown]` (ledger §Unknowns; `C04`
 explicitly flags list format as unstated).
- `[Our design]` fill: OpenValue's UI is an original React 19 component library
 (`src/components/`) built to the *workflows* the docs describe, not to any observed layout. It
 is not an attempt to reproduce the source app's chrome, and no pixels were copied. Where the
 docs describe an interaction (e.g. the "Excel formula bar for humans" subtotal popover, `C02`),
 we implemented the mechanism; the visual design is ours.

### 1.2 The MCP live schema is not observable and the surface is beta

The category's hosted MCP server is documented but its per-tool wire schemas are not published,
and it is explicitly beta/gated (`A15`, `[Observed]` for the endpoints and OAuth flow; `E07`
confirms only **7** snake_case tool ids out of a claimed ~20–23, the rest being display names).
We could not observe:

- Exact request/response JSON schemas for any tool (`[Unknown]`, ledger §API/MCP).
- The true ids for the ~15 build/edit/export tools beyond the 7 confirmed reads (`E07`).
- **Why the OAuth server advertises a single `read` scope while write tools exist** (`E08`,
 `[Observed]` as a documented inconsistency — "capability tiering or doc drift").
- `[Our design]` fill: OpenValue defines its own MCP tool catalog (`src/server/mcp/`, tools
 `business_case_list`, `create_smart_business_case`, `measurement_record`, etc.) with **granular,
 default-off write scopes** (`cases:read|write`, `metrics:write`, `framework:read`, …). The
 single-`read`-scope observation was treated as a weakness to correct, not a spec to match — see
 §2.1. Tool ids are our naming, informed by the 7 confirmed ones but not dependent on the
 unobserved ~15.

### 1.3 Pricing came from an ambiguous secondary surface

The marketing `/pricing` path is a 404; the tier figures (Starter ~$9.6k/yr, Growth ~$25k/yr,
Enterprise from ~$50k/yr, capacity-unit model) come from a single ambiguous secondary surface
(`A21`, `[Inferred]`, confidence 0.5, explicitly flagged "re-verify before quoting"). OpenValue
makes **no pricing claim** and encodes no pricing logic; this row informs GTM strategy docs only,
never the build. Treat the figures as unverified.

### 1.4 Exact RBAC granularity was not observable

Public docs describe a **two-tier** Admin/User model with "straightforward role-based access
rather than granular object-level permissions" (`B22`, `[Observed]`). A finer middle role is only
*inferred* from a stray "need permission to edit Use Cases" phrase (`D06`, `[Inferred]`, 0.45).
The real object-level ACL granularity, field-redaction rules, and role catalog behind the auth
wall are `[Unknown]`.

- `[Our design]` fill: OpenValue ships a **6-role** model (`owner|admin|manager|member|viewer`
 plus external `guest` via share link), object-level `AclEntry` (deny-by-default), and
 server-side field redaction — a deliberately *richer* model than the observed two tiers. This is
 an assumption, not an observation; see §2.2.

### 1.5 Audit-log presence is inferred, not documented

No user-facing audit log is documented for the category. Its existence is only *inferred* from
adjacent signals — MCP per-user attribution, visit/usage counters, input-ownership trails (`D07`,
`[Inferred]`, 0.40). `B22` explicitly notes "no explicit audit log documented." Whether the
category has a hash-chained tamper-evident log, a simple activity feed, or nothing user-facing is
`[Unknown]`.

- `[Our design]` fill: OpenValue implements a real append-only, per-workspace hash-chained
 `AuditEvent` with a `verifyChain()` utility (`src/server/audit/`). This is an original design
 decision presented as a differentiator, not a reproduction of observed behavior.

### 1.6 The formula DSL syntax and evaluation engine were never observed

The category's calculation *structure* is documented (inputs → subtotals → totals, 5 input types,
operators `× − ( )`, refs by name — `D02`, `B09`), but the **exact custom-formula DSL syntax and
evaluation engine are not in public docs** (`G06`, `[Observed]` as a documented gap; the
custom-calc recipe covers structure, not syntax). We do not know whether the source uses a
spreadsheet-style parser, a fixed set of operators, or a general expression language.

- `[Our design]` fill: OpenValue's safe formula engine (parse → restricted AST → validate →
 tree-walking evaluator, never `eval`) and its **function allowlist** are entirely our design.
 See §2.4 for the specific allowlist assumption.

### 1.7 Funding figure discrepancy (unresolved)

Two first-/third-party numbers conflict: an official "$2.7M pre-seed" blog/press framing (`A03`,
`A04`) versus a Crunchbase "~$3.0M seed (May 2023)" aggregator profile (`A05`, `Observed(3P)`,
0.5, flagged "reconcile 2.7 vs 3.0"). We did not resolve which is authoritative. This is a
company-fact discrepancy with **zero bearing on the build** — it is recorded only so the research
is not presented as cleaner than it is.

### 1.8 Other blocked or absent surfaces (for completeness)

Recorded `[Unknown]` in the ledger and not modeled as fact: `robots.txt`/`sitemap.xml` were
unretrievable (`A12`); no public GitHub/Product Hunt footprint (`A17`); no public
SOC 2 / ISO 27001 / DPA / subprocessor / KMS / data-residency documentation (`G05`, `G04`); the
Slack event catalog, call-recorder auth protocol, and any private REST API behind the app wall
(`E03`, `E02`, `E10` — the latter `[Inferred]` that the surface is MCP-first with no public REST).
Whether the category pools anonymized cross-customer benchmarks (a real network-effect moat) or
ships per-org packs is `[Unknown]` (hypothesis: mostly per-org). We did **not** probe any blocked
surface; the clean-room boundary was respected.

---

## 2. Assumptions baked into the build

These are design decisions OpenValue committed to where the evidence was thin or pointed the other
way. They are defensible and documented as blueprint resolutions, but they are *our* bets, not
observations.

### 2.1 Granular, default-off write scopes (evidence showed a single `read` scope)

The strongest observation was a **single advertised `read` scope coexisting with write tools**
(`E08`). OpenValue instead assumes and builds a granular scope model where every write tool
declares a specific default-off scope enforced in the MCP adapter *before* the service call
(blueprint §B.6; `src/server/mcp/` scope map). This is the program's stated "wedge," but it is an
**opinionated correction of the observed behavior**, not a match to it. If the real product
deliberately runs coarse-grained scopes for a reason we could not see, our model diverges by
design.

### 2.2 Six-role RBAC + object ACLs + field redaction (observed model is two-tier)

Observed behavior is Admin/User with visibility by ownership/share and no documented object-level
permissions (`B22`). OpenValue assumes a **6-role** hierarchy, `AclEntry` object-level ACLs
(permission ordering `admin > share > edit > comment > view`), and server-side sensitivity-tagged
field redaction (blueprint §B.8). This resolves a genuine spec conflict (Spec 1 wanted a single
admin; Spec 6 wanted full RBAC) in favor of the richer model, seeded with a single admin as the
*default not the ceiling*. It is more than we observed and should be read as an assumption about
where an enterprise product would land, not a documented fact.

### 2.3 `Workspace` = tenant boundary (Organization/Workspace were conflated in evidence)

The evidence conflated Organization and Workspace, and the dossier itself flagged the relationship
`[Inferred]` (blueprint C5). Four of six internal specs used `workspaceId`; one used
`organizationId` with workspaces nested inside. OpenValue assumes **`Workspace` is the single
tenant boundary** for MVP and renames the tenant key `workspaceId` throughout. Multi-workspace-
per-org is explicitly deferred to EE. If the real product's tenancy is org-over-workspaces, our
one-level model would need a second boundary added later.

### 2.4 Specific formula function allowlist (the real syntax was never observed)

Because the DSL syntax is undocumented (§1.6, `G06`), OpenValue *chose* a concrete allowlist:
binary `+ − × ÷ %`, unary `−`, and functions `min, max, round, abs, sum, avg, if, clamp, pow`
(blueprint §B.4; `src/server/formula/`). Anything outside this set is rejected at validate time.
This is a security-first assumption (small surface, no `eval`) — but the specific function set is
our invention. The observed product may support more, fewer, or different functions; we cannot
know.

### 2.5 Currency actuals normalized via a 5-currency exponent table

Baked into the B2 fix (§3.3): measured Currency actuals are normalized to minor units at write
time using `src/lib/money.ts`, whose exponent table is a hardcoded allowlist of **five** currencies
(USD/EUR/GBP = 2, JPY = 0, KWD = 3) with a **default of 2 decimals** for anything else. The
assumption that two-decimal is a safe default holds for most currencies but is wrong for other
zero- and three-decimal currencies (see §3.3 caveat).

---

## 3. Known limitations of the build

The build is real where the blueprint says "Real" (tenancy + `TenantRepo` + cross-tenant 404,
6-role RBAC + hash-chained audit, formula/ROI engine, snapshot spine, business-case/framework/
realization UI, REST `/api/v1` + OpenAPI + MCP + PAT auth, mock-first VE agent, JSON/CSV/MD/
PDF-print/Present export). The tests pass (346 green), typecheck and lint are clean, and the
one-command offline demo runs. What follows is what is deliberately *not* real, plus the code
review's residual items. Nothing here is hidden behind a happy path — each is reachable.

### 3.1 Intentional MVP stubs (blueprint §B.10)

| Area | Status | What that means in the code |
|---|---|---|
| SSO (OIDC/SAML) | **Stub** | `StubOidcProvider` / `StubSamlProvider` run the full validation path (nonce/state/replay-cache) against local signed fixtures. No real IdP. Real OIDC/SAML is EE. |
| SCIM directory | **Stub** | `StubScimDirectory` at `/scim/v2/Users`, hashed tenant bearer, `DELETE`=suspend, JIT default `member`. Not a live provisioning integration. |
| OAuth2 + PKCE endpoints | **Scaffolded** | `/api/oauth/**` endpoints exist and are test-exercised, but the demo and every test's happy path use machine PATs (`ov_pat_`). Interactive consent is not the primary path. |
| CRM connectors (Salesforce/HubSpot) | **Mock** | Fixture-backed `CrmConnector`; real adapters are `NotImplemented`. Sync reads/writes fixture data, not a live CRM. |
| Warehouse connectors (Snowflake/BigQuery) | **Mock** | Fixture CSV honoring the `(account, metric, period)` row contract. No live warehouse. |
| Slides / PPTX export | **Stub** | `POST …/export/slides` returns `{status:"stubbed"}`. All other export formats are real. |
| NL analytics (text-to-SQL agent) | **Deferred** | Analytics is real but **seeded**: a default view + populated tiles ship; there is no natural-language query agent. Tiles are pre-computed, not generated on demand. |
| Embeddings / vector retrieval | **Deferred** | The VE agent's `ContextRetriever` uses **structured + keyword** retrieval through the service layer only. There is no vector DB and no semantic search in MVP. |
| Web research (Input Scout) | **Deferred** | `safeFetch` SSRF guard is real, but the auto-research tool that would use it is not built. |
| BYOM outbound calls | **Disabled** | Registration + admin UI + `safeFetch` are real; external MCP calls are `enabled=false` by default. |
| Multi-currency FX | **Field only** | Currency is stored per row; there is **no conversion**. Cross-currency math is not supported. |
| KMS-backed secrets | **Seam only** | `LocalSecretCipher` (AES-256-GCM, per-workspace DEK) is real; `KmsSecretCipher` is an unimplemented seam. |
| Postgres RLS | **DDL shipped, not run** | `prisma/rls.sql` exists but is applied only on Postgres; the SQLite demo does not enforce RLS (tenant scoping is enforced in `TenantRepo` instead). |
| Background scheduler | **In-process** | The job scheduler is a single-process abstraction (no Redis/durable queue). See §3.4. |

### 3.2 Deferred code-review findings: A2 and A3 (accepted, documented here)

Two Low-severity architecture findings from `docs/code-review-report.md` were consciously deferred
rather than fixed. Both are real and confirmed in the current code; both are tenant-safe and
non-leaking. They are recorded here as the "known limitations" the review's DEFER-WITH-NOTE
section requires.

**A2 — CRM pull writes rows outside the audited kernel.**
`runCrmPull` (`src/server/services/integrationService.ts:~316`) upserts `Account`/`Opportunity`
rows directly via `rt.repo.create`/`updateById` inside a paginated loop, each write its own
implicit transaction. Only **one run-level** `integration.sync` `AuditEvent` is written (`:258`);
individual Account/Opportunity creations emit **no per-entity `DomainEvent` and no per-entity
audit**, unlike the sibling warehouse path which routes every write through the kernel-audited
`recordMeasurement`. Impact is bounded: the pull *does* call `can(ctx,'admin')` and writes through
the `workspaceId`-scoped `TenantRepo` (no authz/tenant leak), no `account.*`/`opportunity.*` event
type exists so no summary handler depends on it, and upserts key on `crmExternalId` with no cursor
so a partial-failure retry self-reconciles idempotently. **Known limitation:** CRM imports produce
aggregate `SyncRun` audit only, not per-row audit — an operator cannot reconstruct exactly which
rows a partial pull wrote from the audit chain alone.

**A3 — `registerByom` creates the Integration + Secret outside the ByomServer transaction.**
`registerByom` (`src/server/services/integrationService.ts:~562`) calls `createIntegration` and
`setSecret` — each its own `runMutation` (each commits) — **before** opening the `rt.repo.transaction`
that persists the `ByomServer` (`:570`). If the ByomServer create or its in-tx audit write throws,
that transaction rolls back the ByomServer but the already-committed `byom` Integration row and its
encrypted Secret remain — an **orphaned integration + secret** with no referencing ByomServer and
no compensating delete. It also hand-rolls the kernel pipeline (manual `can` + tx + `DomainEvent`
+ audit) instead of expressing the whole thing as one `runMutation`. Impact is minimal: the
orphaned Integration is created disabled/inert, the Secret is write-only AES-sealed (no exposure),
and BYOM external calls stay `enabled=false` regardless. **Known limitation:** a DB error in the
narrow ByomServer-create/audit window can leave dangling (inert, sealed) rows. Fix is to fold the
two pre-tx writes into the ByomServer transaction when this path is next touched.

The three release-gating High findings — **B1** (`shownOnCard` total-selection mismatch), **B2**
(Currency actuals 100x wrong), **A1** (webhook create/delete audit bypass) — and the Medium **B3**
(primary-subtotal-only repointing) were **fixed** and are verified in the current code:
`valueSummaryService.ts` now carries `shownOnCard` on its total query; `webhookService.ts` routes
create/delete through `runMutation`; `measurementService` normalizes Currency actuals to minor
units at write time; and `convertCalculationToTracking` renames the driver ref across **every**
subtotal and total AST, not just the primary subtotal.

### 3.3 B2 caveat: the currency-exponent table is a fixed allowlist

The B2 fix (normalizing Currency improvement-metric actuals to minor units before they meet the
minor-unit frozen baseline) is correct only for currencies whose true minor-unit exponent is in
`MINOR_EXPONENT` (`src/lib/money.ts`): **USD, EUR, GBP (2), JPY (0), KWD (3)**. `minorExponent()`
returns a **default of 2** for any currency not listed. So for a supported-but-unlisted currency
with a non-2 exponent — a zero-decimal currency such as KRW or VND, or a three-decimal currency
such as BHD or TND — `toMinor` applies the wrong scale and the B2 class of mismatch can
**reappear** (actuals scaled by 100 for a true zero-decimal currency, or by 1/10 for a true
three-decimal one). The MVP does not fetch a currency's exponent from any authority; extending the
table is the intended fix. Until then, treat non-listed currencies with non-2 minor units as
unsupported for Currency-typed realization drivers.

### 3.4 In-process scheduler will not survive multi-instance Postgres

The background-job scheduler (`src/server/jobs/`) is an in-process abstraction with no Redis or
durable queue (blueprint risk R14). It drives webhook delivery, sync runs, and export jobs within
a single Node process. On a multi-instance Postgres production deployment, jobs would double-run
or be lost. The interfaces are kept abstract and the Redis/durable-queue swap is documented as the
Postgres production step; per-job tenant re-assertion and cursor-keyed idempotent sync limit the
blast radius, but **the current scheduler is single-instance by design** and is not a
production-scale job system.

---

*This document records the limits of what we know and what we built. Sections labeled
`[Our design]` / `[Open-source extension]` are original OpenValue decisions informed by, not copied
from, publicly documented category behavior. No the reference platform code, copy, brand, or pixels are reproduced.
Where evidence was thin, this document says so rather than inventing certainty.*
