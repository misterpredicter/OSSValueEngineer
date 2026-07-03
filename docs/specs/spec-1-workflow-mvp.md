# Spec 1 — Workflow-First MVP

**Status:** Implementation-ready. Author: Spec 1 owner (Workflow-First MVP).
**Program:** OpenValue — open-source Value Intelligence platform. Clean-room design informed by public research on the value-selling category (dossier + Agents A–H). No competitor code/copy/UI/brand reproduced.
**Reading order for a builder:** this file is self-contained. Ground truth for anything deeper: `docs/product-dossier.md` §5–§13, the internal research corpus (schema), the internal research corpus (workflows), the internal research corpus (MCP), the internal research corpus (UI).
**Evidence discipline:** every product behavior carries a tag. `[Observed/Public]` = documented category behavior (a competitor's public docs). `[Inferred]` = reasoned from evidence. `[Our design]` = original OpenValue decision. `[Open-source extension]` = OSS-specific extension. Confidence noted where it matters. No marketing adjectives; concrete mechanisms only.

---

## 0. What this spec is

The **smallest coherent product** that runs the core value-intelligence loop end-to-end, offline, from one `npm run dev`. It is the MVP boundary named in the dossier §19 ("smallest coherent loop") made buildable. [Our design, from dossier §19 — H2]

The loop, in one line:

> **Define a value framework → author use cases with calculations/inputs → build a business case for an account → generate a value hypothesis → share it (external email-verify link) → after close, convert estimates to tracking and enter monthly measurements → present + export results.**

Everything not on that line is cut (see §2). This spec is the contract a coding agent builds from without re-reading the research.

---

## 1. Goals

1. **G1 — Run the full golden path offline in one command.** `npm install && npm run db:setup && npm run seed && npm run dev` yields a working app that executes the demo script in §17 with zero API keys. [Our design]
2. **G2 — Model the template→instance→estimate→actual spine faithfully.** One `Input` object with `mode ∈ {constant, timeseries}`; use-case cards are deep-copy snapshots of templates; realization is a sibling scenario. This is the load-bearing motif. [Observed/Public — dossier §8, D§7]
3. **G3 — A safe, deterministic formula engine.** Typed inputs → subtotals → totals over named references; AST-evaluated, never `eval`; same code path for projected and realized math. [Observed/Public formula model — D16; sandbox is Our design — G§ formula sandbox]
4. **G4 — Agent-native from day one.** Every core mutation is also an MCP tool over HTTP in the same app, plus a thin REST layer the MCP server calls. [Observed/Public MCP-first — dossier §10; Our design = open + versioned + granular scopes]
5. **G5 — AI behind a provider abstraction with a no-key MOCK mode.** Value-hypothesis generation (the one AI surface in MVP) runs fully offline with deterministic canned output; Anthropic is the default real provider when `ANTHROPIC_API_KEY` is set. [Our design]
6. **G6 — External buyer artifact is first-class.** A no-login, email-verify-stubbed share link renders a Present view of a business case. [Observed/Public accountless access — B21; verify is stubbed = Our design]
7. **G7 — Postgres-portable SQLite.** Prisma schema uses only portable types; a documented one-line switch to Postgres. [Our design / target stack]

---

## 2. Non-goals (ruthlessly cut for MVP)

All cut items are explicitly out; none is a core-loop capability, so none violates the "never move a core-loop capability behind EE later" guardrail. [Our design, per dossier §19]

- **AI Value Engineer / conversational case builder** — cut. The only AI in MVP is value-hypothesis text generation. [Observed feature B13; cut for MVP]
- **CRM / call-recorder / warehouse sync** — cut. Business cases are created in-app against a seeded Account; measurements are entered by hand or via a local CSV import (no Snowflake/BigQuery). [Observed B34/D20; cut]
- **SSO / SAML / SCIM / MFA** — cut. Single seeded workspace, simple session cookie for the one internal user. [Observed G§1; cut]
- **Analytics workspace (Views/Tiles/NL agent)** — cut. No dashboards. [Observed B31–B33; cut]
- **Non-monetary linked-input DAG, use-case variants, properties/taxonomy** — cut. Calculations are single-calc per use case; no cross-calculation links. (Formula engine is *designed* to allow a later DAG but MVP forbids linked inputs.) [Observed B10/D22/D03; cut]
- **Scenarios (multiple side-by-side projections)** — cut to exactly **two** scenarios per case: one **baseline projection** and (post-close) one **realization** scenario. No conservative/moderate/best comparison. [Observed B15; reduced]
- **Ramping / phased %, multi-currency, investment cash-flow views** — reduced: a single flat **investment** (one recurring annual fee + optional one-time year-1 fee) and a simple annual-benefit/ROI/payback calc. No ramp phases. [Observed B16/B19; reduced]
- **Customer survey, threaded commenting, input-ownership avatars** — cut. External viewer is **read-only Present** in MVP (no external editing). [Observed B20/B21; cut]
- **Slide export (PPTX/Google Slides/PDF)** — **stubbed**: a `POST /export/slides` endpoint returns `501 Not Implemented` with a `{status:"stubbed"}` body and is surfaced in UI as a disabled button. MVP export = **CSV + Markdown** of the value summary + a browser **Present mode**. [Observed B24; stubbed per task]
- **Milestones, upsell/renewal** — cut. Realization tracks measurements + value summary only. [Observed B28/B29; cut]
- **Object-level ACLs, audit log, role hierarchy** — cut to a single Admin user + accountless external link. (Schema leaves `tenantId`/`ownerId` columns so EE can layer later, but no enforcement beyond "external link = read-only.") [Our design]

---

## 3. Personas & user stories

Two internal + one external persona for MVP (subset of dossier §4). [Observed/Public personas — B§2]

### Persona A — Value Engineer / Admin ("VE")
Authors the framework and (in a one-person MVP) also builds cases.

- **US-A1** As a VE, I create a **Value Framework** for my workspace so use cases have a home. [Observed — W1]
- **US-A2** As a VE, I create a **Use Case** with an outcome-language name and description. [Observed — B07]
- **US-A3** As a VE, I add a **Calculation** to a use case: typed inputs (Number/Currency/Percentage/Duration/Text), subtotals, and a total, using a formula over named inputs. [Observed — D16]
- **US-A4** As a VE, I define **Global Inputs** (shared benchmarks) and reference them from a calculation so one edit propagates. [Observed — D04]
- **US-A5** As a VE, I set an org **ROI guardrail** (min/max) so out-of-band cases show an internal-only warning. [Observed — D15]

### Persona B — Account Executive ("AE")
Builds and shares the per-deal case.

- **US-B1** As an AE, I create a **Business Case** against a seeded **Account/Opportunity**, picking a summary template. [Observed — B05/D05]
- **US-B2** As an AE, I **add use cases** to the case; each is snapshotted as a **Use Case Card** (deep copy, not a live FK) so later framework edits don't mutate my case. [Observed — D02/D10]
- **US-B3** As an AE, I **override input values** on a card (baseline numbers for this buyer) while formulas stay fixed. [Observed — B06/D08]
- **US-B4** As an AE, I add a simple **Investment** (annual fee + optional one-time) and see computed **annual benefit, ROI multiple, payback months**. [Observed — B19]
- **US-B5** As an AE, I **generate a Value Hypothesis** — an AI qualitative narrative (priorities / challenges / future state) from deal notes — as the first tab of the case. In MOCK mode this is deterministic. [Observed — B22/D17; mock = Our design]
- **US-B6** As an AE, I **share** the case as an external **email-verify link** (verify stubbed) that opens a read-only Present view. [Observed — B21/B23; verify stubbed]
- **US-B7** As an AE, I mark the case **closed-won**, which opens a **Realization** scenario inside the same case (no re-keying — the bridge). [Observed — B26]

### Persona C — Customer Success / Account Manager ("CS")
Tracks realized value post-close. (Same login as VE/AE in MVP; role is conceptual.)

- **US-C1** As CS, I **convert** a projection calculation to tracking: the projected % becomes a time-series **Improvement Metric**; the baseline stays constant; the "after" input is renamed. One-way. [Observed — D11]
- **US-C2** As CS, I **enter monthly measurements** (`YYYY-MM` + value + source), which carry forward until changed; optionally **import a CSV** of measurements. [Observed — D10]
- **US-C3** As CS, I view a **Value Summary**: realized-to-date, per-use-case breakdown, benefit-over-time, and a realized-vs-estimated overlay. [Observed — D09]
- **US-C4** As CS, I **export** the summary as CSV and Markdown, and **present** it in browser Present mode. [Observed export intent B24; format = Our design (CSV/MD)]

### Persona D — External buyer / Champion (accountless)
- **US-D1** As a champion, I open a shared link, pass the **email-verify stub**, and read the **Present view** (executive summary, use-case values, ROI, and — post-close — realized value). Read-only in MVP. [Observed — B23; read-only + stub = Our design]

### Persona E — Agent / MCP client
- **US-E1** As an MCP client (Claude Desktop, or the built-in test harness), I connect to the OpenValue MCP server over HTTP and call tools to list/read frameworks and cases, create a case, edit inputs, generate a hypothesis, and read the value summary — the same operations as the UI, attributed and scope-gated. [Observed MCP-first — dossier §10; Our design = granular scopes]

---

## 4. System requirements

- **SR1 — Single Next.js 15 App Router app** hosts UI (React 19), REST route handlers under `app/api/`, and the MCP HTTP endpoint under `app/api/mcp/`. No separate services. [Target stack]
- **SR2 — Prisma + SQLite** for the runnable demo; schema Postgres-compatible (§6.6). One `prisma/schema.prisma`. [Target stack]
- **SR3 — Deterministic seed** (`npm run seed`) builds the "Northwind Analytics" workspace: 1 framework, 1 global-input set + ROI guardrail (min 3x / max 15x), 3 use cases (2 cost-saving, 1 revenue), and 3 business cases at different lifecycle stages — pre-sale open; closed-won early realization *below* estimate; mature realization *at/above* estimate. All fictional. [Our design — dossier §19 seed strategy H7]
- **SR4 — AI provider abstraction** (`lib/ai/provider.ts`) with `MockProvider` (default, no key) and `AnthropicProvider` (used iff `ANTHROPIC_API_KEY` set). Only surface used: `generateValueHypothesis(context) → {priorities, challenges, futureState}`. Mock output is a deterministic template filled from the case's notes/account fields. [Our design; Anthropic = target stack default]
- **SR5 — In-process job scheduler abstraction** (`lib/jobs/scheduler.ts`) — a trivial `enqueue(fn)` that runs async in-process (no Redis). Used only for the async **slide-export stub** and value-summary recompute-on-write. [Target stack]
- **SR6 — Formula engine** (`lib/formula/`) — parser → restricted AST → evaluator; allowlisted operators `+ - * / ( )` and functions `min,max,round`; references resolve to inputs/subtotals/global inputs by name; no clock/random/IO; node/depth/op-count/timeout caps; cycle guard. Identical path for projected and realized calcs. [Observed formula model D16; sandbox = Our design G]
- **SR7 — TypeScript strict**, **Vitest** for unit/integration tests, deterministic engine snapshots. [Target stack]
- **SR8 — MCP server** via `@modelcontextprotocol/sdk` mounted over HTTP in-app; tools are thin wrappers over the same service functions the REST handlers call (one business-logic layer, two transports). [Target stack + Our design]

---

## 5. Golden-path scope decisions (the cut, resolved)

| Dimension | MVP decision | Evidence |
|---|---|---|
| Scenarios per case | Exactly 2: `PROJECTION` (baseline) + optional `REALIZATION` | Observed B15 reduced |
| Calc complexity | 1 calculation per use case; inputs→subtotals→total; **no linked inputs / no DAG** | Observed D16; DAG cut |
| Time model | Whole months, `YYYY-MM`; carry-forward fill | Observed D10/D28 |
| Ramping | None (flat benefit) | Observed B16 cut |
| Investment | 1 recurring annual fee + optional 1 one-time (year-1) fee | Observed B19 reduced |
| AI | Value hypothesis only; mock default | Observed B22; mock Our design |
| Collaboration | External **read-only** Present link, email-verify **stub** | Observed B21/B23 reduced |
| Export | CSV + Markdown + browser Present; **slides stubbed 501** | Observed B24 stubbed |
| Analytics | None | Observed B31 cut |
| Realization | Convert calc → measurements → value summary. No milestones/renewal | Observed D09–D11; rest cut |

---

## 6. Data model implications

Prisma models. Only the entities the golden path touches. Portable types only (§6.6). Tags mark provenance of each entity's shape.

### 6.1 Identity / tenancy (minimal)
```
Workspace { id, name, createdAt } // [Inferred tenancy — D§1]
User { id, workspaceId, email, name, role("admin"|"user"), createdAt } // [Observed 2-tier — D19]
```
MVP seeds one Workspace + one User (role `admin`). `workspaceId` present on every row for EE multi-tenancy later; no cross-tenant enforcement in MVP beyond scoping queries by the session workspace. [Our design]

### 6.2 CRM/deal (seeded, not synced)
```
Account { id, workspaceId, name, industry, numberOfEmployees, annualRevenue } // [Observed — D§4]
Opportunity { id, workspaceId, accountId, name, amount, closeDate, stage, status } // [Observed — D§4]
```
No CRM connector; seeded directly. `status` drives the case bridge (open → closed_won). [Observed status-from-CRM — D§3]

### 6.3 Value Framework (templates)
```
ValueFramework { id, workspaceId, name } // [Observed — D§1]
UseCase { id, frameworkId, name, description, valueCategory("cost"|"revenue"|"risk") } // [Observed B07; valueCategory simple enum = Our design]
GlobalInput { id, frameworkId, name, valueType, value, unit? } // [Observed — D04]
ROIGuardrail { id, frameworkId, minRoi Float, maxRoi Float } // [Observed — D15]
Calculation { id, useCaseId, name } // [Observed — D16]
InputDef { id, calculationId, name, valueType("number"|"currency"|"percentage"|"duration"|"text"),
 defaultValue String?, unit String?, highlighted Bool, order Int } // [Observed — D16]
Subtotal { id, calculationId, name, formula String, isPrimary Bool, order Int } // [Observed — D16]
Total { id, calculationId, name, formula String } // [Observed — D16]
CalculationGlobalInput { calculationId, globalInputId } // join, reference-by-name in formulas // [Observed — D04]
```
`valueType` enum stored as string (portable). Formulas are strings evaluated by the engine (§8). One `Total` per calculation in MVP. [Our design]

### 6.4 Business Case (instance)
```
BusinessCase { id, workspaceId, opportunityId, name, summaryTemplate("standard"|"three_whys"|"command"),
 status("open"|"closed_won"), currency, createdAt, updatedAt } // [Observed — D05]
ValueHypothesis{ id, businessCaseId, priorities String, challenges String, futureState String,
 generatedBy("mock"|"anthropic"), createdAt } // [Observed — D17; provider tag Our design]
Scenario { id, businessCaseId, kind("PROJECTION"|"REALIZATION"), contractMonths Int, createdAt } // [Observed scenario/realization-as-scenario — D08/D09]
UseCaseCard { id, scenarioId, sourceUseCaseId, name, description, valueCategory,
 templateVersionRef String, order Int } // deep-copy snapshot // [Observed snapshot-on-instantiate — D02/D10]
CardCalculation{ id, useCaseCardId, name } // copied calc structure
CardInput { id, cardCalculationId, name, valueType, value String, unit?,
 mode("constant"|"timeseries"), category("readily_available"|"internal"|"improvement_metric"),
 locked Bool, globalInputId String?, note String? } // [Observed one-input-two-modes — D06/D§7]
CardSubtotal { id, cardCalculationId, name, formula, isPrimary Bool, order Int }
CardTotal { id, cardCalculationId, name, formula }
Investment { id, scenarioId, feeName, feeType("recurring"|"one_time"), annualAmount Float } // [Observed — D07 reduced]
```
The **projection snapshot** lives in the `Card*` tables — a deep copy of the template at instantiation, so framework edits never retro-mutate a case. `templateVersionRef` records provenance. [Observed — D02/D10]

### 6.5 Value Realization (actuals)
```
ImprovementMetric { id, scenarioId, cardInputId, name, baselineInputRef String,
 projectedPercent Float } // baseline immutable; store projected % for variance // [Observed — D11/D§7]
Measurement { id, improvementMetricId, month String /* YYYY-MM */, value Float,
 source("manual"|"csv"|"warehouse"), createdAt } // carry-forward at read time // [Observed — D10]
ValueSummary { id, scenarioId, realizedToDate Float, computedAt DateTime } // denormalized cache // [Observed — D09]
```
Realization is a **sibling `Scenario`** (`kind=REALIZATION`) sharing structure with the projection. Conversion (§9) flips a `CardInput.mode` to `timeseries`, creates an `ImprovementMetric`, and renames the "after" input. One-way. [Observed — D§7]

### 6.6 Sharing (accountless external)
```
SharedLink { id, businessCaseId, token String @unique, accessLevel("present_readonly"),
 requireEmailVerify Bool, createdAt } // [Observed accountless link — D23; readonly = MVP]
ShareVisit { id, sharedLinkId, verifiedEmail String?, verifiedAt DateTime?, createdAt } // email-verify stub trail // [Our design]
```
Email-verify is a **stub**: submitting any syntactically valid email marks the visit `verifiedAt=now()` and sets a cookie; no email is sent. [Observed email-verify gate — B23; stub = Our design]

### 6.7 Portability (Postgres switch)
- Use only Prisma-portable scalar types: `String, Int, Float, Boolean, DateTime`. **No** SQLite-only features, **no** `Json` native type (store JSON as `String` if ever needed), **no** enums at the DB level (model enums as `String` with app-level validation — SQLite lacks native enums and this keeps parity). Money as `Float` in MVP (documented limitation: switch to Prisma `Decimal` when moving to Postgres for exact arithmetic). [Our design]
- Month values are `String` `YYYY-MM` (portable, sortable lexically). [Observed month model — D10]
- **Switch to Postgres:** change `datasource db { provider = "postgresql", url = env("DATABASE_URL") }`, run `prisma migrate deploy`. Document in README. No schema edits required. [Our design]

---

## 7. Computed values (denormalized, recomputed on write)

Per scenario, recomputed by `lib/valuation/compute.ts` whenever a card input/investment/measurement changes (via the in-process scheduler, SR5):

- `annualBenefit` = Σ over cards of each card's `Total` evaluated (projection) or realized-benefit (realization). [Observed — B19/D§4]
- `annualInvestment` = Σ recurring annual fees (+ one-time amortized to year 1 for payback). [Observed — D07]
- `roiMultiple` = `annualBenefit / annualInvestment` (guard divide-by-zero → null). [Observed — D§4]
- `paybackMonths` = `12 * annualInvestment / annualBenefit` clamped ≥0. [Observed — B19]
- `guardrailFlag` = `roiMultiple < minRoi || > maxRoi` — **internal-only** (never serialized to the external Present payload). [Observed internal-only guardrail — D15]
- Realization: `realizedToDate` = Σ monthly benefit from measured improvement %, carry-forward applied. Persisted to `ValueSummary`. [Observed — D09/D§7]

---

## 8. Formula engine (`lib/formula/`)

**The single most correctness-critical component.** [Observed model D16; sandbox Our design G]

- **Grammar:** numbers, parenthesized expressions, binary `+ - * /`, unary `-`, function calls `min(a,b) | max(a,b) | round(a) | round(a,n)`, and **references** — bare names resolving to an `InputDef`/`Subtotal`/`GlobalInput` (or their `Card*` equivalents) by exact name within the calculation's scope (global inputs resolve last). Percentages stored as their numeric value; the author writes `(1 - Improvement %)` where `Improvement %` resolves to e.g. `0.5`. [Observed operators/example — D16]
- **Pipeline:** `tokenize → parse to AST → validate (allowlist + reference existence + cycle check) → evaluate`. Never `eval`/`Function`/`vm`. [Our design — G formula sandbox]
- **Limits:** max AST depth 32, max nodes 512, evaluation is pure (no clock/random/IO), 50ms soft timeout per calc. Reject on violation with a typed error. [Our design]
- **Cycle guard:** subtotals may reference earlier subtotals; build a dependency graph and reject cycles at validate time (even though MVP forbids cross-calc linked inputs, intra-calc subtotal refs still need the check). [Observed DAG risk — D22; guard Our design]
- **Determinism:** identical inputs → identical output; engine is snapshot-tested (§14). Realized calcs run the **same** evaluator with `timeseries` inputs resolved to the carry-forward value for the target month. [Observed same-path reuse — D§7]

Reference resolution order within a card calc: local `CardInput` → local `CardSubtotal` → `GlobalInput`. Ambiguous names are a validation error. [Our design]

---

## 9. Estimate → actual conversion (the core transform)

Triggered by US-C1 / `convert_calculation` tool. One-way. [Observed — D11/D§7]

1. Precondition: `BusinessCase.status = closed_won` and a `REALIZATION` scenario exists (auto-created on close, US-B7). [Observed bridge — B26]
2. Pick the projection card + calculation to track. Its projected-% input (e.g. `Improvement %` = 0.5) is recorded as `ImprovementMetric.projectedPercent`. [Observed — D11]
3. The **baseline input** (e.g. `Annual Hours (Current)`) stays `constant` and immutable. [Observed — D§7]
4. The **"after" input** flips `mode → timeseries`, is **renamed** (`Expected Tickets/Day (After)` → `Measured Tickets/Day`), and its formula in the total is rewritten to compute **actual improvement from measured value vs baseline** (engine handles both forms). [Observed — D11]
5. Monthly `Measurement` rows feed the timeseries input; the total recomputes realized benefit per month with carry-forward; `ValueSummary.realizedToDate` is updated. [Observed — D10/D09]
6. `ValueSummary` exposes realized-to-date, per-card breakdown, benefit-over-time series, and a **realized-vs-estimated overlay** (estimate curve toggle = a display choice, both computed server-side). [Observed — D09]

---

## 10. API implications (REST route handlers)

One business-logic layer (`lib/services/*`) called by both REST and MCP. REST base: `/api/v1`. JSON, cursor-free simple lists for MVP, `Idempotency-Key` accepted on mutations (honored best-effort in-memory). Errors: RFC 9457 problem+json. [Observed REST-gap → we ship REST — dossier §10; Our design]

Endpoints (all workspace-scoped by session; external endpoints separate):

**Framework**
- `POST /framework` · `GET /framework/:id`
- `POST /use-cases` · `GET /use-cases/:id` · `POST /use-cases/:id/calculations`
- `POST /global-inputs` · `PATCH /global-inputs/:id` (edit propagates by reference) [Observed — D04]
- `PUT /roi-guardrail`

**Business case**
- `POST /business-cases` (`{opportunityId, summaryTemplate}`) — creates case + empty PROJECTION scenario [Observed — D05]
- `GET /business-cases/:id` (returns computed totals + guardrailFlag, internal view) [Observed computed-view — D§9]
- `POST /business-cases/:id/cards` (`{useCaseId}`) — deep-copy snapshot [Observed — D02]
- `PATCH /cards/:id/inputs/:inputId` (`{value}`) — override [Observed — D06]
- `PUT /scenarios/:id/investment`
- `POST /business-cases/:id/value-hypothesis` — generate via AI provider (mock default) [Observed — D17]
- `POST /business-cases/:id/close-won` — flips status, opens REALIZATION scenario (the bridge) [Observed — B26]

**Realization**
- `POST /scenarios/:id/convert-calculation` (`{cardCalculationId, afterInputId, projectedPercent}`) [Observed — D11]
- `POST /metrics/:id/measurements` (`{month, value, source}`) · `POST /scenarios/:id/measurements/import-csv` [Observed — D10]
- `GET /scenarios/:id/value-summary` [Observed — D09]

**Sharing / external (no session; token-scoped)**
- `POST /business-cases/:id/share` → `{token, url}` [Observed — D23]
- `POST /share/:token/verify` (`{email}`) — **stub**; sets cookie, records ShareVisit [Observed gate B23; stub Our design]
- `GET /share/:token/present` — external Present payload (**no guardrailFlag, no internal notes**) [Observed progressive disclosure — dossier §13]

**Export**
- `GET /scenarios/:id/export.csv` · `GET /scenarios/:id/export.md` [Observed export intent B24; format Our design]
- `POST /business-cases/:id/export/slides` → **501** `{status:"stubbed"}` [Observed B24; stubbed per task]

---

## 11. MCP implications (`app/api/mcp/`)

MCP server via `@modelcontextprotocol/sdk` over streamable HTTP in the same app. Tools are thin wrappers over `lib/services/*` (same code as REST). Every tool call attributed to the authenticating principal; MVP auth = local no-auth mode (or a static bearer token) suitable for offline demo; OAuth is EE. [Observed MCP-first — dossier §10; local/no-auth for air-gap = Open-source extension H4.3]

**Granular scopes** (fixing the observed single-`read` weakness), enforced per tool; write scopes default-off: `framework:read|write`, `cases:read|write`, `metrics:write`, `export:read`. [Our design — dossier §10]

**MVP tool set (explicit + versioned, `openvalue.v1`)** — a deliberately small allowlist, not the ~23 the category exposes: [Observed per-client allowlisting reconciled — dossier §10]

| Tool id | Scope | Maps to |
|---|---|---|
| `list_business_cases` | cases:read | GET /business-cases |
| `get_business_case` | cases:read | GET /business-cases/:id |
| `get_value_framework` | framework:read | GET /framework/:id |
| `create_business_case` | cases:write | POST /business-cases |
| `add_use_case_to_case` | cases:write | POST /:id/cards |
| `edit_card_input` | cases:write | PATCH /cards/:id/inputs/:inputId |
| `generate_value_hypothesis` | cases:write | POST /:id/value-hypothesis |
| `close_won` | cases:write | POST /:id/close-won |
| `convert_calculation` | metrics:write | POST /scenarios/:id/convert-calculation |
| `record_measurement` | metrics:write | POST /metrics/:id/measurements |
| `get_value_summary` | cases:read | GET /scenarios/:id/value-summary |

**MCP resources (read surfaces):** `value_framework`, `business_case`, `value_summary`. [Observed resources — dossier §10]

High-impact actions (create share link, export) are **excluded from autonomous MCP reach** in MVP and require direct UI action. [Our design safety — dossier §9]

---

## 12. UI implications (Next.js App Router, React 19)

Fresh, original layout — not a competitor clone. Lightweight components (no heavy UI kit). A **single scrollable case canvas** rather than deep tab trees where possible. [Observed patterns are emulable, not the pixels — dossier §13]

Routes:
- `/` — Business Cases list (seeded 3 cases at different stages). [Observed home-list — dossier §13]
- `/framework` — Use Case library + editor; calculation editor (inputs/subtotals/total + live formula preview); Global Inputs; ROI guardrail. [Observed framework screens — dossier §13]
- `/cases/:id` — the case canvas: **Value Hypothesis** (first section) → **Use Case Cards** (editable inputs) → **Investment** → computed **ROI/payback/annual benefit** with internal **guardrail warning** chip. Buttons: Generate Hypothesis, Share, Present, Close-Won, Export. [Observed case workspace — dossier §13]
- `/cases/:id/present` — internal Present mode: linear, arrow-key nav, jump-links, account logo placeholder. [Observed present mode — B23]
- `/cases/:id/realization` — appears after close-won: Convert-calculation control, Measurements grid (month × metric, carry-forward), **Value Summary** (realized-to-date, per-card, benefit-over-time chart with estimate overlay toggle), Export CSV/MD. [Observed realization screens — D09–D11]
- `/share/:token` — external gate → email-verify stub → read-only Present (no guardrail, no internal notes). [Observed accountless present — B23]

Key interaction primitives to implement (patterns, not protected design): **formula-bar-for-humans** popover (hover a total → plain-language calc trail); **same object two modes** (case canvas ↔ Present via a toggle, not a separate export); **suggestion-beside-original** is *not* needed (no inline AI edits in MVP); **estimate-vs-realized overlay toggle** on the summary chart. [Observed primitives — dossier §13/§16]

Guardrail warning and any internal notes are **never rendered on `/share/:token`**. Server enforces this by using the external Present payload (§10), not by client-side hiding. [Observed internal-only + Our design server-side redaction]

---

## 13. Dependencies

- Runtime: Node 20+, `next@15`, `react@19`, `@prisma/client`, `prisma`, `@modelcontextprotocol/sdk`, `@anthropic-ai/sdk` (only imported by `AnthropicProvider`, lazy). [Target stack]
- Dev/test: `typescript` (strict), `vitest`, `tsx` (seed/scripts), `zod` (request + formula-input validation). [Target stack]
- No Redis, no external DB, no UI kit lock-in (hand-rolled components + CSS modules or a minimal utility layer). [Target stack]
- Formula engine, valuation, and services are **pure TS with no framework imports** so they are unit-testable and reusable by REST + MCP. [Our design]

---

## 14. Test plan (Vitest)

Deterministic; the seed doubles as fixtures so demo/tests/docs never drift. [Our design — dossier §19 H7]

**Unit**
- **Formula engine:** snapshot tests over a corpus — `Annual Hours (Current) * Improvement %`, nested parens, `min/max/round`, percentage handling, division-by-zero, unknown reference (error), cycle (error), depth/node-limit breach (error), non-numeric input (error). [Observed model D16; Our design coverage]
- **Valuation:** annualBenefit/ROI/payback for known seeded inputs; guardrailFlag boundaries at exactly min and max; divide-by-zero → null ROI. [Observed — §7]
- **Carry-forward:** measurement at `2026-01` applies to `2026-02..12` until a `2026-04` value overrides. [Observed — D10]
- **Conversion:** convert flips mode, creates ImprovementMetric with projectedPercent, renames after-input, keeps baseline constant; second conversion attempt on same calc rejected (one-way). [Observed — D11]

**Integration (service layer, in-memory SQLite)**
- **Snapshot isolation:** create case → add card → edit template use case → assert card unchanged (deep-copy proven). [Observed — D02]
- **The bridge:** close-won creates exactly one REALIZATION scenario, preserves projection. [Observed — B26]
- **Golden path:** a single test drives the entire §17 script through the service layer and asserts final `realizedToDate` and export contents. [Our design]
- **External redaction:** `/share/:token/present` payload contains no `guardrailFlag` and no internal note fields, even when the internal case is out-of-guardrail. [Observed internal-only — D15]

**MCP**
- `tools/list` returns exactly the 11 v1 tools; a `cases:write` tool called without write scope → error; `create_business_case` via MCP produces the same entity as REST. [Our design]

**AI provider**
- MockProvider returns deterministic hypothesis for a fixed context (snapshot); provider selection uses Anthropic only when key present (mocked SDK, no network). [Our design]

**Export**
- `export.csv` / `export.md` byte-stable for a seeded realization scenario; `export/slides` returns 501 `{status:"stubbed"}`. [Our design]

---

## 15. Risks

- **R1 — Formula engine safety/complexity.** A hand-rolled evaluator is the highest-bug-density surface. Mitigation: tiny allowlisted grammar, no linked-input DAG in MVP, exhaustive snapshot corpus, hard limits. [Our design — G]
- **R2 — Snapshot vs live-template confusion.** If cards FK-live to templates, framework edits corrupt closed cases. Mitigation: deep-copy `Card*` tables + `templateVersionRef`; integration test R proves isolation. [Observed — D02]
- **R3 — One-input-two-modes leakage.** Converting must not mutate the baseline or lose the projected %. Mitigation: store `projectedPercent` + immutable baseline; one-way guard. [Observed — D§7]
- **R4 — External payload leaking internal data** (guardrail, notes, investment if hidden). Mitigation: separate server-built external DTO; redaction test. [Observed internal-only — D15]
- **R5 — Float money imprecision.** MVP uses `Float`; rounding drift in ROI. Mitigation: document; round display to sensible precision; switch to `Decimal` on Postgres. [Our design]
- **R6 — SQLite/Postgres drift.** Using `Json`/enums/SQLite features would break portability. Mitigation: §6.6 type discipline + a CI note to run schema against Postgres before EE. [Our design]
- **R7 — MCP scope enforcement gap.** Easy to wire tools without checking scope (the exact weakness observed in the category). Mitigation: scope check in the shared service-call wrapper, unit-tested. [Observed weakness — dossier §10]
- **R8 — Demo determinism.** Any clock/random in valuation or mock AI breaks the golden-path assertion. Mitigation: pure engine, seeded fixed dates, deterministic mock. [Our design]

---

## 16. MVP vs Ambitious

### MVP version (this spec)
The golden path in §17, offline, one command. 11 MCP tools, 2 scenarios/case, single flat calc per use case, mock AI, CSV/MD/Present export, slides stubbed, email-verify stubbed, no CRM/warehouse/analytics/SSO.

### Ambitious version (explicitly deferred; do not build now)
- Real Anthropic AI Value Engineer (conversational case builder, plan→approve→execute→undo). [Observed B13]
- Multiple scenarios + ramping + non-monetary linked-input DAG + properties/variants. [Observed B10/B15/B16/D03]
- Warehouse-native realization (Snowflake/BigQuery/Postgres/DuckDB `(account,metric,period)` view + dbt). [Observed data-platforms; Open-source extension H4.2]
- CRM bidirectional sync + write-back. [Observed B34]
- External **editing** + customer survey + threaded comments + input-ownership provenance. [Observed B20/B21]
- Real slide export (PPTX/PDF), analytics workspace + NL agent, milestones, upsell/renewal. [Observed B24/B31/B28/B29]
- Full OAuth 2.1 MCP, object-level ACLs, hash-chained audit log, SSO/SCIM. [Observed G§1; Our design G§2]

---

## 17. The golden-path demo script (the MVP contract)

The finished MVP **must** support this exact sequence, offline, no keys. It is also the §14 golden-path integration test. Workspace "Northwind Analytics" is seeded. [Our design — dossier §19]

1. **Framework.** Open `/framework`. Show the seeded Value Framework with 3 use cases (e.g. "Reduce support handling cost", "Cut onboarding time", "Increase upsell revenue"), each with one calculation (typed inputs → subtotal → total), a shared **Global Input** (e.g. "Fully-loaded hourly cost"), and an **ROI guardrail** min 3x / max 15x. Edit the global input; show it would propagate to referencing calcs. [US-A1..A5]
2. **Create case.** From the seeded open **Opportunity** (Account "Contoso"), create a **Business Case** with the "standard"-style summary template → lands on `/cases/:id` with an empty PROJECTION scenario. [US-B1]
3. **Add use cases.** Add two use cases as **cards** (deep-copy snapshots). Override baseline inputs for Contoso (e.g. tickets/day, headcount). Watch **annual benefit / ROI / payback** compute live; hover a total to see the plain-language formula trail. [US-B2..B4]
4. **Guardrail.** Nudge an input so ROI exceeds 15x → internal **guardrail warning** chip appears (visible internally only). [US-A5]
5. **Value hypothesis.** Click **Generate Value Hypothesis** → MockProvider returns deterministic priorities/challenges/future-state as the first section. [US-B5]
6. **Share.** Click **Share** → get an external link. Open `/share/:token` in a fresh context → **email-verify stub** (enter any email) → read-only **Present** view; confirm the guardrail warning and internal notes are **absent**. [US-B6, US-D1]
7. **Close-won (the bridge).** Back internally, click **Close-Won** → status flips, a **REALIZATION** scenario opens inside the same case with no re-keying. [US-B7]
8. **Convert.** On `/cases/:id/realization`, **convert** one card's calculation: projected % becomes an Improvement Metric; baseline stays constant; the "after" input is renamed and set to `timeseries`. [US-C1]
9. **Measure.** Enter monthly **measurements** for `2026-01..2026-04` (one below estimate, later ones at/above); optionally **import a CSV**. Carry-forward fills the gaps. [US-C2]
10. **Value summary.** View **realized-to-date**, per-card breakdown, and the benefit-over-time chart; toggle the **realized-vs-estimated** overlay. [US-C3]
11. **Export + present.** **Export CSV** and **Markdown** of the summary; open **Present** mode. Confirm **Export Slides** button is disabled / returns `501 {status:"stubbed"}`. [US-C4]
12. **Agent parity (optional).** Point an MCP client (or the built-in test harness) at the OpenValue MCP server; call `get_value_framework`, `create_business_case`, `edit_card_input`, `generate_value_hypothesis`, `get_value_summary` — same results as the UI, scope-gated. [US-E1]

**Acceptance:** all 12 steps pass in the browser and the golden-path Vitest asserts the final `realizedToDate` and export bytes. [Our design]

---

## 18. Open-source extension opportunities (design hooks, not MVP work)

Left as clean seams so the community/EE can extend without refactoring the core. [Open-source extension — dossier §19]

- **OE1 — Framework-as-code.** The framework/use-case/calculation tree serializes to round-trippable YAML/JSON; MVP already deep-copies at instantiate, so a `framework export/import` is a thin add. Enables Git-versioned, diffable value IP. [Open-source extension — H4]
- **OE2 — Open MCP tool schemas.** The `openvalue.v1` tool set is published + versioned; forkable. Adding tools = registering a service wrapper. [Open-source extension — dossier §10]
- **OE3 — Pluggable warehouse source.** Measurement ingestion goes through a `MeasurementSource` interface (MVP: manual + CSV). Postgres/DuckDB/Parquet/Snowflake connectors drop in behind it via the documented `(account, metric, period)` contract. [Open-source extension — H4.2]
- **OE4 — Pluggable benchmarks.** `GlobalInput` with `sourceUrl/sampleSize/asOfDate` becomes a `Benchmark` subtype fed by community packs. [Open-source extension — D§8]
- **OE5 — BYO-LLM provider.** The AI provider abstraction (MockProvider/AnthropicProvider) already admits a local/self-hosted model for air-gapped buyers. [Open-source extension — dossier §9]
- **OE6 — Value-model schema as interchange standard.** The Prisma value graph is the seed of the open schema the dossier names as OpenValue's single best moat; keep entity shapes clean and documented. [Open-source extension — dossier §18 moat #2]

*End of Spec 1. Sections tagged [Our design] / [Open-source extension] are original OpenValue decisions informed by, not copied from, publicly documented category behavior.*
