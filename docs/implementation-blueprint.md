# OpenValue — Merged Implementation Blueprint

**Role:** Chief Architect merge of Spec 1 (Workflow MVP), Spec 2 (Domain Model), Spec 3 (API & MCP), Spec 4 (AI Value Engineer), Spec 5 (UX), Spec 6 (Enterprise/Data/Governance), grounded in `docs/product-dossier.md`.
**Status:** Canonical build contract. A coding agent builds from this file + the coding backlog (`docs/coding-backlog.md`) without re-reading the six specs.
**Program:** OpenValue — original open-source Value Intelligence platform, clean-room, informed by public research on the category. No the reference platform code, copy, brand, or pixels reproduced.

**Evidence discipline (preserved from the specs):** `[Observed/Public]` = documented category behavior; `[Inferred]` = reasoned from evidence; `[Assumption]` = gap-fill; `[Unknown]` = unseen; `[Our design]` / `[Open-source extension]` = original OpenValue decisions. Confidence carried where a source reports it. No marketing adjectives — concrete mechanisms only.

**Fixed stack (design target for every decision below):** TypeScript strict; Next.js 15 App Router (single app: UI + REST route handlers); Prisma on SQLite for the runnable demo, schema kept Postgres-compatible; MCP server via `@modelcontextprotocol/sdk` over HTTP in the same app; React 19 + lightweight hand-rolled components; Vitest; deterministic seed. AI behind a provider abstraction with a no-key MOCK MODE (offline default); Anthropic when `ANTHROPIC_API_KEY` set. Background jobs = in-process scheduler abstraction (no Redis). Boot: `npm install && npm run db:setup && npm run seed && npm run dev`.

---

# PART A — Spec comparison: agreements, conflicts, sequencing

## A.1 Where the six specs agree (the load-bearing consensus)

These are settled; build them as stated. All six converge here (Spec 1 §2/§6, Spec 2 §5, Spec 3 SR2, Spec 4 §7, Spec 5 §API, Spec 6 §6):

1. **One single Next.js app.** UI + REST (`/api/v1`) + MCP (`/api/mcp`) + agent (`/api/agent`) + external share (`/api/share`) in one process. No separate services. [Target stack]
2. **One service layer is the only writer.** `src/server/services/*` is the single business-logic + authorization + audit choke point. UI route handlers, REST handlers, MCP tools, and the AI agent are all **thin adapters** that construct an `AuthContext` and call the same service functions. This is the single most important architectural invariant across all six specs. [Our design — Spec 2 §6, Spec 3 SR2, Spec 4 R2, Spec 6 §6]
3. **Template → instance → estimate → actual spine.** A `UseCaseTemplate` is deep-copied (snapshot, `templateVersionRef`) into a `UseCaseCard` on a `Scenario`; a `CalcInput` carries `valueMode ∈ {constant, timeseries}`; realization is a sibling `Scenario` (`kind=realization`); conversion is one-way and preserves an immutable baseline + `projectedPercent`. [Observed/Public — dossier §12, D02/D§7]
4. **Snapshot isolation.** Editing a template never retro-mutates existing cases; the only by-reference exception is `GlobalInput`. [Observed/Public — D02/D04]
5. **Safe formula engine, never `eval`.** Parse → restricted AST → validate (allowlist + reference existence + cycle detection) → tree-walking evaluator with node/depth/op-count/timeout caps; identical path for projected, realized, and AI-authored formulas. [Observed model D16; sandbox = Our design — Spec 1 §8, Spec 2 §5.5, Spec 4 §9.3, Spec 6 §4.10]
6. **Agent-native.** Every core operation is an MCP tool with a **granular, default-off write scope** (fixing the observed single-`read`-scope weakness). [Observed MCP-first — dossier §10; granular scopes = Our design]
7. **AI behind a provider abstraction, MOCK default.** Deterministic offline mock; Anthropic when keyed; documented local-model seam. Every AI write passes a draft → approval-card → apply → undo loop; every AI value carries provenance + assumption flag. [Our design — Spec 4]
8. **Tenancy + audit are real, not cosmetic.** Every tenant-scoped row carries an immutable tenant key set server-side; append-only hash-chained audit; cross-tenant reads return 404 (no existence oracle). [Our design — Spec 2 §5, Spec 6 §4]
9. **Postgres-portable SQLite.** Portable Prisma scalar types only; documented one-line provider switch; RLS DDL shipped but applied only on Postgres. [Our design]
10. **The seed is the single fixture.** The fictional "Northwind Analytics" workspace backs the demo, the integration tests, and the docs so they never drift. [Our design — dossier §19]

## A.2 Conflicts, named and resolved

Each conflict is resolved with reasoning. The resolution is binding for the build.

| # | Conflict | Positions | **Resolution + reasoning** |
|---|---|---|---|
| C1 | **Money type** | Spec 1: `Float` (documented limitation). Spec 2 & 6: integer **minor units** (cents). | **Integer minor units (`Int`), currency stored per row.** The domain and enterprise owners are right; float ROI drift breaks the deterministic golden-path assertion (Spec 1 R8 contradicts Spec 1's own Float choice). Display rounding at the serializer. Postgres switch documents optional `Decimal`. |
| C2 | **Formula storage** | Spec 1: formula **string**, parsed at eval. Spec 2: stored **AST (`Json`)**, human string derived for display. | **Stored AST (`Json`).** Removes a runtime parse/injection surface, makes formulas diffable, and is required by the "formula bar for humans" (derive text from AST, never parse for display). A parser still exists for *authoring* (user types → parse → validate → store AST); it never runs at evaluation time. |
| C3 | **Enum encoding** | Spec 1/2/3: `String` enums (SQLite has no native enums), Zod-validated. Spec 6: "Prisma `enum` (portable)". | **`String` enums, app-level union types + Zod validation.** Prisma enums are **not** supported on SQLite; Spec 6 is factually wrong here. Values are chosen to promote losslessly to native Postgres enums later. |
| C4 | **`Json` vs `String` for structured columns** | Spec 1: avoid `Json`, store as `String`. Spec 2/3/4: use Prisma `Json` (TEXT on SQLite, `jsonb` on Postgres). Spec 6: store as `String` + `JSON.parse`. | **Use Prisma `Json`.** It is supported on both providers and is cleaner for the AST, event payloads, and denormalized summaries. Spec 1/6 caution is over-conservative. One rule: never rely on DB-side JSON operators in app code (portable), do all JSON logic in TS. |
| C5 | **Tenant key name** | Spec 1/2/3/4: `workspaceId`; `Workspace` = tenant. Spec 6: `organizationId`; `Organization` = tenant with `Workspace` inside. | **`workspaceId`; `Workspace` = the tenant boundary for MVP.** Four of six specs and the golden path use it; the dossier itself flags Organization/Workspace as conflated `[Inferred]`. Multi-workspace-per-org is post-MVP EE. Spec 6's `organizationId` is renamed `workspaceId` throughout. |
| C6 | **RBAC in MVP** | Spec 1: cut to a single admin user. Spec 2: org roles + object ACLs + audit chain in MVP. Spec 6: full 6-role RBAC + ACLs + field redaction in MVP. | **Build real tenancy + RBAC + audit; seed a single admin as the *default*, not the *ceiling*.** The task lists CA2 (auth/tenancy/RBAC/audit) as a first-class workstream, so Spec 1's minimalism is overruled. MVP ships: `TenantRepo`, `AuthContext`, one `can()` check, org roles (`owner/admin/manager/member/viewer` + `guest` via share link), object `AclEntry`, server-side field redaction, hash-chained audit. SSO/SCIM = stubs (C10). |
| C7 | **Audit model shape** | Spec 2: `AuditLog` (per-workspace `seq`, hash-chained) **plus** `DomainEvent` outbox. Spec 3 & 6: `AuditEvent` (hash-chained). | **One canonical `AuditEvent`** (hash-chained, per-workspace monotonic `seq`, before/after **references** not raw values) **plus** Spec 2's `DomainEvent` transactional outbox (drives audit + webhooks + summary rebuild). Merge the two audit names into `AuditEvent`. |
| C8 | **Scenarios per case** | Spec 1: exactly 2 (PROJECTION + REALIZATION). Spec 2: `baseline\|alternative\|realization` (N). Spec 5: conservative/moderate/best + realization, with a compare-table router. | **Schema and services support N scenarios (`kind ∈ baseline\|alternative\|realization`); MVP UI ships the scenario compare table (Spec 5 U7).** Spec 1's "exactly 2" is relaxed to "≥ baseline + realization." The golden-path *demo script* still walks baseline→realization for legibility, but the capability is the richer one. Invariant kept: exactly one `realization` scenario per case. |
| C9 | **Linked-input cross-calc DAG** | Spec 1: cut (single calc, no cross-calc links). Spec 2 & 6: linked-input DAG + cycle detection in MVP. | **Engine + schema support the linked-input DAG and cycle detection (Spec 2); the golden-path seed uses single-calc use cases (Spec 1) plus one non-monetary linked-calc fixture to exercise the DAG in tests.** Capability present and tested; demo stays simple. Cycle detection is mandatory regardless (intra-calc subtotal refs need it). |
| C10 | **AI scope in MVP** | Spec 1: only value-hypothesis text. Spec 4 & 5: full conversational VE agent (draft→approve→undo) in MVP. | **Build the VE agent (Spec 4) mock-first as CA11.** The task explicitly names CA11 (AI value engineer). MVP intents: `draft_case, suggest_use_cases, fill_inputs, draft_hypothesis, explain`. Value-hypothesis is one intent, not the whole surface. Structured (non-embedding) retrieval; streaming in mock mode is a stretch inside MVP. |
| C11 | **API auth in MVP** | Spec 3: OAuth2 + PKCE + dynamic client registration + discovery in MVP. Spec 1: local no-auth / static bearer for offline demo. | **Machine PAT (`ov_pat_`) + granular scopes + a local no-auth dev mode are the *real MVP path*; OAuth2 Authorization-Code+PKCE endpoints are built as scaffolding but the demo and tests use PATs.** Granular scope enforcement in the service wrapper is MVP (it is the wedge, all specs agree). Full OAuth interactive consent is exercised by tests but not on the golden path. SSO (OIDC/SAML) = stub (C6/C10). |
| C12 | **Export surface** | Spec 1: CSV + MD + Present, slides 501-stubbed. Spec 3: no file export in MVP. Spec 5: CSV/JSON + PDF client-render + PPTX job. Spec 6: normalized JSON + CSV bundle + flat 27-col row. | **MVP export = normalized JSON + CSV bundle + Markdown summary + browser Present mode + PDF via client print. PPTX/slide export = stubbed background job returning `{status:"stubbed"}`.** Merges Spec 1+5+6; Spec 3's "no file export" is overruled (file export is an OSS wedge, dossier §11). Slides are the only stub here. |
| C13 | **Webhooks in MVP** | Spec 3: outbound webhooks + HMAC + retry + dead-letter in MVP. Spec 2: endpoint table present, no dispatch. | **`DomainEvent` outbox = MVP; webhook registration + HMAC-signed delivery via the in-process scheduler = MVP but wave-3 priority.** Spec 3's wedge is honored (event-driven, no polling), Spec 2's caution becomes the sequencing (dispatch is the last thing wired). Dead-letter after 6 attempts, SSRF-guarded target. |
| C14 | **Folder root** | Spec 1: `lib/*` + `app/*`. Spec 3/4: `src/server/*` + `app/api/*`. Spec 6: `lib/db/`. | **`src/` root: `src/app/` (Next routes + UI), `src/server/` (services, formula, ai, jobs, db, auth, audit, integrations), `src/components/`, `src/lib/` (pure shared utils).** Adopts the `src/server/*` convention (Spec 3/4) which gives cleaner disjoint ownership; Spec 1's `lib/formula` becomes `src/server/formula`. |
| C15 | **REST base path** | Spec 3: `/api/v1`. Spec 5: `/api/*` (unversioned). | **`/api/v1` for the documented REST surface** (versioning is a Spec 3 requirement and an OSS DX promise). UI calls the same `/api/v1`. Non-versioned `/api/mcp`, `/api/agent`, `/api/share` for the other transports. |
| C16 | **ID type** | Spec 2: `cuid()`. Spec 6: `uuid()`. | **`cuid()`.** Domain owner's choice; deterministic seeds pin fixed IDs anyway. |
| C17 | **Milestones / ramping / timeline in MVP** | Spec 1: cut milestones/ramping. Spec 2/5: include. | **Schema includes `Timeline/Phase/RampPhase/Milestone`; MVP realization UI ships Measurements + Milestones + Value Summary (Spec 5 U15); ramping/phases are schema-present but the golden path uses flat benefit (Spec 1).** |

## A.3 What to build first vs postpone

**Build first (the honest MVP — must run offline, one command, golden path end-to-end):**
- Foundation, canonical schema, `TenantRepo`, `AuthContext` + `can()`, hash-chained audit, `DomainEvent` outbox.
- Formula + ROI engine (parse→AST→validate→evaluate; cycle detection; guardrail eval).
- Domain services: framework authoring, snapshot instantiation, business-case build, estimate→actual conversion, measurements, value summary.
- Business-case builder UI, framework editor UI, realization UI, minimal analytics view.
- REST `/api/v1` core + MCP server (thin adapters, granular scopes, PAT auth) + external share (email-verify stub).
- VE agent, mock-first, with the draft→approve→undo loop.
- Mock CRM + warehouse connectors + `safeFetch` SSRF guard + secret handling.
- The Northwind seed (1 framework, 4-5 use cases, 3 business cases incl. one post-sale with 6 months of measurements) + docs + golden-path e2e test.

**Postpone (schema seams present, behavior EE/ambitious — do NOT build now):**
- Real OIDC/SAML/SCIM (stubs only); real Salesforce/HubSpot/Snowflake/BigQuery connectors (mock only).
- Embeddings/vector retrieval; web-research (Input-Scout) tool; streaming polish.
- Real PPTX/Google-Slides export; analytics NL text-to-SQL agent (seeded tiles only in MVP).
- Multi-currency FX conversion; use-case variants + property-driven AI relevance beyond tags.
- KMS-backed secrets; Postgres RLS enforcement in prod; multi-workspace-per-org; multi-user live presence.
- Full OAuth interactive consent as the primary MCP path (scaffolded, PAT is the demo path).

---

# PART B — Merged architecture

## B.1 Module map (folder structure, disjoint ownership)

```
openvalue/
├── prisma/
│ ├── schema.prisma # THE canonical schema (§B.2) [CA3]
│ ├── rls.sql # Postgres-only RLS DDL (not run on SQLite) [CA2]
│ └── seed/ # deterministic demo seed (Northwind) [CA12]
│ ├── seed.ts # entry: npm run seed
│ ├── framework.ts, cases.ts, realization.ts, analytics.ts
│ └── fixtures/ # crm/, warehouse/, injection/ [CA10/CA11]
├── src/
│ ├── app/
│ │ ├── (internal)/ # authed UI: home, cases, framework, realization, analytics, settings
│ │ │ ├── page.tsx # case list [CA5]
│ │ │ ├── cases/[id]/... # case canvas, present, realization [CA5/CA7]
│ │ │ ├── framework/... # library, use-case+formula editor [CA6]
│ │ │ ├── realization/... # portfolio roll-up [CA7]
│ │ │ ├── analytics/... # views + tiles [CA8]
│ │ │ └── settings/... # users, integrations, audit, branding [CA2/CA10]
│ │ ├── share/[token]/... # external present-first, email-verify [CA5/CA9]
│ │ └── api/
│ │ ├── v1/**/route.ts # documented REST surface [CA9]
│ │ ├── mcp/route.ts # MCP server (streamable HTTP + SSE) [CA9]
│ │ ├── agent/**/route.ts # agent sessions/messages/approve/undo [CA11]
│ │ ├── oauth/**/route.ts # OAuth2+PKCE scaffolding (secondary) [CA9]
│ │ ├── scim/v2/Users/route.ts# SCIM stub [CA2]
│ │ └── share/**/route.ts # token-scoped external endpoints [CA9]
│ ├── server/
│ │ ├── db/ # TenantRepo, prisma client wrapper [CA2] (raw prisma banned outside here)
│ │ ├── auth/ # AuthContext, can(), sessions, PAT, TOTP, IdP/Directory stubs [CA2]
│ │ ├── audit/ # AuditEvent writer + hash chain + verifyChain [CA2]
│ │ ├── events/ # DomainEvent outbox + dispatcher [CA2/CA9]
│ │ ├── formula/ # tokenizer, parser, AST types, validator, evaluator, roi [CA4]
│ │ ├── valuation/ # compute annualBenefit/roi/payback/realizedToDate [CA4]
│ │ ├── services/ # THE service layer (one authz + audit path) [CA3 owns core; CA5-11 add methods]
│ │ │ ├── frameworkService.ts, useCaseService.ts, calculationService.ts
│ │ │ ├── businessCaseService.ts, scenarioService.ts, investmentService.ts
│ │ │ ├── realizationService.ts, measurementService.ts, valueSummaryService.ts
│ │ │ ├── hypothesisService.ts, shareService.ts, exportService.ts
│ │ │ ├── analyticsService.ts, integrationService.ts, secretService.ts
│ │ │ └── agentService.ts # orchestrator-facing staging/apply/undo
│ │ ├── ai/ # AiProvider, MockProvider, AnthropicProvider, retriever, prompts [CA11]
│ │ ├── jobs/ # in-process scheduler abstraction [CA1]
│ │ ├── integrations/ # CrmConnector/WarehouseConnector ifaces + mock adapters [CA10]
│ │ ├── net/ # safeFetch (SSRF guard) [CA10]
│ │ ├── mcp/ # tool registry (declarative), scope map, resources, prompts [CA9]
│ │ ├── rest/ # REST helpers: problem+json, cursor, idempotency, openapi [CA9]
│ │ └── errors.ts # shared error taxonomy (RFC 9457 + MCP codes) [CA9]
│ ├── components/ # in-house React 19 primitives + composites + tokens [CA5 owns library; CA6-8 consume]
│ └── lib/ # pure shared utils (money, dates YYYY-MM, ids, canonicalize)[CA1]
├── tests/ # Vitest: unit, integration, cross-tenant probe, injection, golden-path
└── docs/ # postgres-switch.md, warehouse-view-contract.md, sso-real.md, trust/, openapi
```

**Ownership rule:** a file has exactly one owning workstream. The single **shared file** is `prisma/schema.prisma` (owned by CA3, appended by CA2/CA9/CA10 via reviewed additive migrations) and the `src/server/services/*` directory (CA3 owns the core methods and the `doThing(ctx, args, opts?)` signature contract; CA5-CA11 add their own service files/methods). All cross-workstream contact is through typed service signatures, never shared mutable modules.

## B.2 Canonical Prisma schema (resolves Spec 2 vs 1/3/6 into ONE)

Base = Spec 2 (the fullest). Applied resolutions: `workspaceId` tenant key (C5); money `Int` minor units (C1); formula `ast Json` (C2); `String` enums (C3); `Json` for structured columns (C4); merged `AuditEvent` + `DomainEvent` (C7); `cuid()` ids (C16); OAuth/token/idempotency from Spec 3; RBAC/secret/sync/export from Spec 6. Portable types only: `String, Int, Float, Boolean, DateTime, Json`. No `@db.*`, no native enums, no scalar lists (join tables instead).

```prisma
datasource db { provider = "sqlite" url = env("DATABASE_URL") } // flip to "postgresql" for prod; no schema edits
generator client { provider = "prisma-client-js" }

// ── Identity / tenancy ───────────────────────────────────────────────
model Workspace { // = tenant boundary (C5)
 id String @id @default(cuid())
 name String
 slug String @unique
 defaultCurrency String @default("USD")
 ssoMode String @default("local") // local|oidc|saml [String enum C3]
 adminGlobalRead Boolean @default(false)
 retentionPolicyJson Json?
 createdAt DateTime @default(now())
 updatedAt DateTime @updatedAt
}
model User {
 id String @id @default(cuid())
 workspaceId String
 email String
 name String?
 orgRole String @default("member") // owner|admin|manager|member|viewer [Our design C6]
 canEditFramework Boolean @default(false)
 status String @default("active") // active|suspended
 totpSeedCipher String? recoveryCodesHash String? externalId String?
 createdAt DateTime @default(now())
 @@unique([workspaceId, email]) @@index([workspaceId])
}
model Team { id String @id @default(cuid()) workspaceId String name String @@index([workspaceId]) }
model TeamMembership { teamId String userId String @@id([teamId, userId]) }
model Session { id String @id @default(cuid()) workspaceId String userId String createdAt DateTime @default(now()) revokedAt DateTime? }

// ── RBAC (Spec 6 §4.2 → workspaceId) ─────────────────────────────────
model AclEntry { // object-level ACL, deny-by-default
 id String @id @default(cuid()) workspaceId String
 objectType String objectId String
 principalType String // user|team|role
 principalId String
 permission String // view|comment|edit|share|admin
 createdAt DateTime @default(now())
 @@unique([objectType, objectId, principalType, principalId, permission])
 @@index([workspaceId, objectType, objectId])
}

// ── CRM / deal (seeded or mock-synced) ───────────────────────────────
model Account { id String @id @default(cuid()) workspaceId String name String industry String? numberOfEmployees Int? annualRevenueMinor Int? crmExternalId String? @@index([workspaceId]) }
model Opportunity {
 id String @id @default(cuid()) workspaceId String accountId String
 name String amountMinor Int? currency String @default("USD")
 closeDate DateTime? stage String? status String? // status derived from CRM Is Won/Is Closed [Observed D§3]
 ownerUserId String? crmExternalId String?
 @@index([workspaceId, accountId])
}

// ── Value Framework (templates) ──────────────────────────────────────
model ValueFramework { id String @id @default(cuid()) workspaceId String @unique version Int @default(1) name String }
model UseCaseTemplate {
 id String @id @default(cuid()) frameworkId String
 name String description String? version Int @default(1)
 valueCategory String // cost|revenue|risk [Observed B07]
 parentUseCaseId String? isVariant Boolean @default(false)
 @@index([frameworkId])
}
model PropertyCategory { id String @id @default(cuid()) workspaceId String name String @@index([workspaceId]) }
model PropertyValue { id String @id @default(cuid()) categoryId String label String }
model UseCaseProperty { useCaseId String propertyValueId String @@id([useCaseId, propertyValueId]) }

model Calculation { // TEMPLATE (useCaseId set) OR INSTANCE snapshot (useCaseCardId set)
 id String @id @default(cuid()) workspaceId String
 useCaseId String? // template
 useCaseCardId String? // instance snapshot
 name String
 mode String @default("projection") // projection|tracking (post-conversion) [Observed D11]
 @@index([workspaceId])
}
model CalcInput {
 id String @id @default(cuid()) workspaceId String calculationId String
 refName String // stable id used in AST refs
 displayName String
 type String // Number|Currency|Percentage|Duration|Text [Observed D16]
 unit String? defaultValue Float? presetsJson Json? highlighted Boolean @default(false)
 // instance-only (null on template):
 category String? // ReadilyAvailable|Internal|ImprovementMetric
 valueNumber Float? // NOTE: currency inputs carried as minor units in valueNumber-adjacent Int? see valueMinor
 valueMinor Int? // money inputs use minor units (C1)
 valueMode String @default("constant") // constant|timeseries (estimate→actual unifier) [Observed D§7]
 locked Boolean @default(false)
 globalInputId String? // by-reference link to shared benchmark (C4/D04)
 linkedFromSubtotalId String? // linked-input DAG edge (C9)
 distributionPct Float? // siblings sum to 1.0 ±1e-4
 source String? assumption Boolean @default(false) // AI provenance lineage (Spec 4 §12)
 projectionSnapshotJson Json? // frozen projected % + baseline for variance
 @@index([calculationId]) @@index([workspaceId])
}
model Subtotal { id String @id @default(cuid()) calculationId String name String refName String ast Json isPrimary Boolean @default(false) }
model Total { id String @id @default(cuid()) calculationId String name String refName String ast Json shownOnCard Boolean @default(true) }
model GlobalInput {
 id String @id @default(cuid()) workspaceId String name String type String
 valueNumber Float? valueMinor Int?
 isBenchmark Boolean @default(false) sourceUrl String? sampleSize Int? asOfDate DateTime?
 @@index([workspaceId])
}
model CalculationGlobalInput { calculationId String globalInputId String @@id([calculationId, globalInputId]) }
model RoiGuardrail { id String @id @default(cuid()) workspaceId String @unique minRoi Float? maxRoi Float? }
model Note { id String @id @default(cuid()) calcInputId String @unique body String citationUrl String? }
model SupportingContent { id String @id @default(cuid()) workspaceId String useCaseId String? kind String title String url String? @@index([workspaceId]) }

// ── Business Case (instances) ────────────────────────────────────────
model BusinessCase {
 id String @id @default(cuid()) workspaceId String
 opportunityId String? @unique
 name String ownerUserId String currency String @default("USD")
 contractLengthMonths Int @default(12)
 frameworkVersionRef Int // snapshot provenance [Observed D02]
 lifecycle String @default("draft") // draft|editing|saved|shared|closed_won|realization_active|renewal|closed_lost|archived [Spec 2 §9]
 levelOfDetail String @default("LOW") // LOW|MEDIUM|HIGH
 createdAt DateTime @default(now()) updatedAt DateTime @updatedAt
 @@index([workspaceId])
}
model ValueHypothesis { id String @id @default(cuid()) businessCaseId String @unique templateKind String? priorities String challenges String futureState String generatedBy String @default("mock") createdAt DateTime @default(now()) }
model DealContext { id String @id @default(cuid()) businessCaseId String @unique accountOverview String? notes String? contextQuality Int @default(0) }
model CallTranscript { id String @id @default(cuid()) dealContextId String provider String externalId String? body String provenance String @default("transcript") }
model Scenario {
 id String @id @default(cuid()) workspaceId String businessCaseId String
 name String kind String @default("baseline") // baseline|alternative|realization (C8)
 isRealization Boolean @default(false)
 contractTermsJson Json?
 @@index([businessCaseId])
}
model UseCaseCard { // deep-copy snapshot of a template on a scenario
 id String @id @default(cuid()) workspaceId String scenarioId String
 templateUseCaseId String templateVersionRef Int
 name String description String? valueCategory String
 startMonth Int? endMonth Int? order Int @default(0)
 @@index([scenarioId])
}
model Investment { id String @id @default(cuid()) scenarioId String @unique }
model InvestmentFee { id String @id @default(cuid()) investmentId String name String feeType String interval String yearValuesJson Json } // feeType recurring|one_time
model Timeline { id String @id @default(cuid()) scenarioId String @unique }
model Phase { id String @id @default(cuid()) timelineId String name String startMonth Int endMonth Int }
model RampPhase { id String @id @default(cuid()) timelineId String startMonth Int endMonth Int rampPct Float @default(1.0) }
model CustomerSurvey { id String @id @default(cuid()) businessCaseId String @unique }
model SurveyResponse { id String @id @default(cuid()) surveyId String inputRefName String submittedValue Float attributedTo String? comment String? status String @default("pending") } // pending|accepted|dismissed
model Comment { id String @id @default(cuid()) workspaceId String businessCaseId String authorLabel String body String targetKind String targetId String parentCommentId String? resolved Boolean @default(false) createdAt DateTime @default(now()) @@index([businessCaseId]) }

// ── Value Realization (actuals) ──────────────────────────────────────
model Measurement {
 id String @id @default(cuid()) workspaceId String calcInputId String
 month String // YYYY-MM [Observed D10]
 value Float // improvement metrics are ratios/counts, not money → Float ok
 source String @default("manual")// manual|csv|warehouse|customer_reported
 warehouseMappingId String?
 createdAt DateTime @default(now())
 @@unique([calcInputId, month]) @@index([workspaceId])
}
model Milestone { id String @id @default(cuid()) workspaceId String scenarioId String name String scope String startMonth String plannedEndMonth String endMonth String? @@index([scenarioId]) }
model MilestoneUseCase { milestoneId String useCaseCardId String @@id([milestoneId, useCaseCardId]) }
model ValueSummary { id String @id @default(cuid()) scenarioId String @unique realizedToDateMinor Int @default(0) estimatedToDateMinor Int @default(0) perUseCaseJson Json overTimeJson Json computedAt DateTime @default(now()) }

// ── Analytics read model ─────────────────────────────────────────────
model BusinessCaseSummary { // 1 row/opportunity, event-rebuilt (Spec 2 §8)
 id String @id @default(cuid()) workspaceId String businessCaseId String @unique
 accountName String? ownerName String? currency String
 annualBenefitMinor Int @default(0) annualInvestmentMinor Int @default(0)
 roi Float? paybackMonths Int? contractLengthMonths Int useCaseCount Int @default(0)
 levelOfDetail String numberOfVisits Int @default(0) externalCollaborators Int @default(0)
 scenarioMode String? valueRealizedToDateMinor Int @default(0)
 status String? stage String? url String? createdAt DateTime updatedAt DateTime
 @@index([workspaceId])
}

// ── Sharing / external ───────────────────────────────────────────────
model SharedLink { id String @id @default(cuid()) workspaceId String businessCaseId String token String @unique accessLevel String @default("present_readonly") scope String @default("view") requireEmailVerify Boolean @default(true) expiresAt DateTime? revokedAt DateTime? createdAt DateTime @default(now()) @@index([businessCaseId]) }
model ExternalCollaborator { id String @id @default(cuid()) workspaceId String sharedLinkId String email String verified Boolean @default(false) role String @@index([workspaceId]) }
model ShareVisit { id String @id @default(cuid()) sharedLinkId String verifiedEmail String? verifiedAt DateTime? createdAt DateTime @default(now()) }

// ── OAuth / tokens / idempotency (Spec 3) ────────────────────────────
model OAuthClient { id String @id @default(cuid()) workspaceId String clientId String @unique clientSecret String? redirectUrisJson Json grantTypesJson Json dynamic Boolean @default(false) createdAt DateTime @default(now()) }
model OAuthAuthCode { code String @id clientId String workspaceId String userId String scopes String codeChallenge String codeChallengeMethod String redirectUri String expiresAt DateTime consumedAt DateTime? }
model AccessToken { id String @id @default(cuid()) tokenHash String @unique kind String workspaceId String userId String clientId String? scopes String expiresAt DateTime revokedAt DateTime? createdAt DateTime @default(now()) } // kind: oauth|pat
model RefreshToken { id String @id @default(cuid()) tokenHash String @unique accessTokenId String workspaceId String userId String clientId String familyId String rotatedFrom String? usedAt DateTime? expiresAt DateTime hardExpiresAt DateTime revokedAt DateTime? }
model IdempotencyKey { id String @id @default(cuid()) workspaceId String route String key String responseJson Json statusCode Int createdAt DateTime @default(now()) @@unique([workspaceId, route, key]) }

// ── Integrations / secrets / sync / export (Spec 6, workspaceId) ─────
model Integration { id String @id @default(cuid()) workspaceId String kind String connectorId String status String @default("disconnected") configJson Json hasSecret Boolean @default(false) cadenceSeconds Int @default(900) @@index([workspaceId]) }
model Secret { id String @id @default(cuid()) workspaceId String integrationId String ciphertext String keyId String iv String tag String createdAt DateTime @default(now()) }
model WarehouseSource { id String @id @default(cuid()) workspaceId String connectorId String cursor String? @@index([workspaceId]) }
model WarehouseMetricMapping { id String @id @default(cuid()) workspaceId String scenarioId String calcInputId String metricId String @@unique([scenarioId, calcInputId]) }
model ByomServer { id String @id @default(cuid()) workspaceId String url String protoVersion String @default("2024-11-05") authKind String secretId String? createdBy String enabled Boolean @default(false) }
model MockCrmWriteBack { id String @id @default(cuid()) workspaceId String externalOpportunityId String payloadJson Json createdAt DateTime @default(now()) }
model SyncRun { id String @id @default(cuid()) workspaceId String connectorId String kind String startedAt DateTime @default(now()) finishedAt DateTime? status String rowsRead Int @default(0) rowsApplied Int @default(0) rowsRejected Int @default(0) cursorBefore String? cursorAfter String? errorCode String? errorMessage String? @@index([workspaceId, connectorId]) }
model ExportJob { id String @id @default(cuid()) workspaceId String businessCaseId String? format String status String requestedBy String filePath String? rowCount Int @default(0) createdAt DateTime @default(now()) expiresAt DateTime? }

// ── Webhooks (Spec 3, dispatched via scheduler) ──────────────────────
model WebhookEndpoint { id String @id @default(cuid()) workspaceId String url String secretRef String eventTypes String active Boolean @default(true) createdAt DateTime @default(now()) }
model WebhookDelivery { id String @id @default(cuid()) endpointId String eventId String eventType String payloadJson Json status String attempts Int @default(0) nextAttempt DateTime? lastError String? createdAt DateTime @default(now()) }

// ── Agent / audit / events ───────────────────────────────────────────
model AgentSession { id String @id @default(cuid()) workspaceId String businessCaseId String userId String provider String model String? status String @default("active") retrievalSnapshotRef String? createdAt DateTime @default(now()) }
model AgentMessage { id String @id @default(cuid()) sessionId String role String content String planRef String? createdAt DateTime @default(now()) }
model ProposedChange { id String @id @default(cuid()) workspaceId String sessionId String kind String targetRef String forwardCommandJson Json inverseCommandJson Json diffSummaryJson Json provenanceJson Json warningsJson Json status String @default("pending") decidedBy String? decidedAt DateTime? } // pending|approved|rejected
model AuditEvent { // merged AuditLog+AuditEvent (C7): hash-chained, per-workspace seq
 id String @id @default(cuid()) workspaceId String seq Int
 timestamp DateTime @default(now())
 actorType String actorId String? onBehalfOf String?
 action String objectType String? objectId String? outcome String reasonCode String?
 surface String // ui|rest|mcp|agent|sync|seed
 scopesUsed String? beforeRef String? afterRef String? requestId String? provenanceTags String?
 prevHash String? hash String // sha256(prevHash + canonical(record-without-hash))
 @@unique([workspaceId, seq]) @@index([workspaceId, objectType, objectId]) @@index([workspaceId, action])
}
model DomainEvent { id String @id @default(cuid()) workspaceId String type String entityType String entityId String payloadJson Json dispatched Boolean @default(false) createdAt DateTime @default(now()) @@index([workspaceId, dispatched]) }
```

**Money encoding note (C1):** money lives in `*Minor Int` fields (cents). Non-money numeric inputs and improvement-metric measurements use `Float` (ratios/counts). A `CalcInput` of `type=Currency` uses `valueMinor`; other numeric types use `valueNumber`. The valuation engine reads the right one by `type`.

**Postgres switch (documented in `docs/postgres-switch.md`):** change `provider` to `"postgresql"`, set `DATABASE_URL`, run `prisma migrate deploy`, then apply `prisma/rls.sql` (RLS policies on `workspaceId`). No schema edits. Optionally promote `String` enums to native enums and money `Int` to `Decimal`.

## B.3 Service-layer boundaries (one authorization path)

**Contract every service method obeys** (Spec 4 §7.1, Spec 6 §6):
```ts
function doThing(ctx: AuthContext, args: DoThingArgs, opts?: { dryRun?: boolean; idempotencyKey?: string }): Promise<DoThingResult | ProposedChange>
```
- `AuthContext { workspaceId, principal:{type:'user'|'service'|'agent', id, onBehalfOf?}, orgRole, teamIds, scopes[], via:'ui'|'rest'|'mcp'|'agent' }` — built once per request in middleware, passed explicitly, never read from globals.
- **Every mutation, in order:** `authorize (can()) → validate (Zod) → mutate (prisma.$transaction via TenantRepo) → emit DomainEvent (same tx) → write AuditEvent → return`. Reads run `can()` then a **redacting serializer** (sensitivity-tagged financial/PII fields stripped for `viewer`/`guest`).
- **`TenantRepo`** is the only module allowed to import the raw Prisma client (ESLint `no-restricted-imports` + CI grep enforce this). It injects `where:{workspaceId}` on reads and stamps `workspaceId` on writes. Cross-workspace id → **404, never 403**.
- **`opts.dryRun:true`** returns a `ProposedChange` (forward + inverse command + computed effects + warnings) **without persisting** — this is how the agent stages writes. REST/MCP call with `dryRun:false`.
- **The four callers (UI handlers, REST `/api/v1`, MCP tools, agent) never touch Prisma; they build an `AuthContext` and call services.** This is the single invariant that makes authz + audit non-bypassable. A CI check asserts no mutating route lacks a `can()` call.

`can(ctx, permission, object) → boolean`: resolves org-role base grants, then object `AclEntry` grants (union over user + team + role principals), permission ordering `admin > share > edit > comment > view`. Guest is a `SharedLink` capability, not an AclEntry.

## B.4 Formula engine design (`src/server/formula/`)

The single most correctness-critical component (Spec 1 §8, Spec 2 §5.5, Spec 6 §4.10). Pure TS, no framework imports, no `eval`/`Function`/`vm`.

- **Two entry points:** `parse(source: string) → Ast` (authoring only, e.g. formula builder / AI proposal) and `evaluate(ast: Ast, scope: RefScope) → number` (runtime). Stored form is always the AST (`Json`); display strings are `render(ast) → string` ("formula bar for humans"), never re-parsed.
- **AST node kinds:** `{kind:'num', value}`, `{kind:'ref', refName}`, `{kind:'binop', op, left, right}` (`+ - * / %`), `{kind:'unary', op:'-', arg}`, `{kind:'call', fn, args}`.
- **Allowlisted functions only:** `min, max, round, abs, sum, avg, if, clamp, pow`. Unknown identifier / disallowed function → reject at validate.
- **Reference resolution** within a card calc, in order: local `CalcInput.refName` → local `Subtotal.refName` → workspace `GlobalInput.name`. Ambiguous name = validation error. Cross-object/cross-workspace ref = hard error.
- **Dependency graph + cycle detection (C9):** one unified graph builder covering input→subtotal→total→linked-input→downstream-calc edges (linked-input DAG per Spec 2). Topological sort; back edge → reject with the cycle path. Evaluation is topo order with per-node memoization.
- **Resource limits:** max AST depth 32, max nodes 512, max ops per eval, 50ms wall-clock soft timeout; guard divide-by-zero (→ null ROI upstream), `NaN`/`Infinity`, overflow. Reject on breach with a typed error.
- **Determinism:** no clock/random/IO; identical inputs → identical output; snapshot-tested corpus. Realized calcs run the **same** evaluator with `timeseries` inputs resolved to the carry-forward value for the target month.
- **ROI/valuation (`src/server/valuation/`):** `annualBenefit = Σ card Totals`; `annualInvestment = Σ recurring fees (+ one-time amortized to year 1 for payback)`; `roiMultiple = annualBenefit/annualInvestment` (÷0 → null); `paybackMonths = 12*annualInvestment/annualBenefit` clamped ≥0; `guardrailFlag = roi < minRoi || roi > maxRoi` — **internal-only, never serialized to the external Present payload**; `realizedToDate` = Σ monthly benefit from measured improvement with carry-forward. All money in minor units.

## B.5 REST surface summary (`/api/v1`, Spec 3)

JSON; `Authorization: Bearer`; cursor pagination (`?cursor=&limit=1..100`, default 25, stable `updatedAt desc,id desc`); `Idempotency-Key` on all mutations; RFC 9457 problem+json errors; `OpenValue-Version` header; `GET /api/v1/openapi.json` (OpenAPI 3.1). Resources: `business-cases` (+ `/scenarios`, `/calculations`, `/cards`, `/value-hypothesis`, `/close-won`, `/share`, `/export`), `scenarios/{id}` (+ `/investment`, `/convert-calculation`, `/measurements`, `/value-summary`), `value-frameworks` (+ `/use-cases`, `/calculations`), `global-inputs`, `roi-guardrail`, `accounts` (+ `/metrics` ingest on the `(account,metric,period)` contract), `analytics/pipeline`, `analytics/use-cases`, `exports`, `webhooks`, `mcp-connections` (BYOM), `audit`, `integrations`, `sync-runs`. External (token-scoped, no session): `POST /api/share/{token}/verify` (email stub), `GET /api/share/{token}/present` (redacted DTO). Slides: `POST /api/v1/business-cases/{id}/export/slides` → `{status:"stubbed"}` (C12).

## B.6 MCP tool list (final, `openvalue.v1`)

Thin adapters over `src/server/services/*`; every tool declares a required scope enforced **before** the service call. Naming = stable snake_case. Auth = PAT/local mode in the demo (C11).

**Read:** `business_case_list` (cases:read), `business_case_get` (cases:read), `value_framework_get` (framework:read), `use_case_list` (framework:read), `global_input_list` (framework:read), `value_hypothesis_get` (cases:read), `value_summary_get` (cases:read), `measurement_list` (cases:read), `pipeline_analytics_get` (analytics:read), `use_case_analytics_get` (analytics:read).

**Write (the wedge — real writes under default-off scopes):** `create_smart_business_case` (cases:write), `create_standalone_business_case` (cases:write), `add_use_case_to_case` (cases:write), `business_case_update` (cases:write), `calculation_build` (cases:write), `calculation_edit` (cases:write), `input_edit` (cases:write), `input_link_global` (cases:write), `scenario_edit` (cases:write), `generate_value_hypothesis` (cases:write), `close_won` (cases:write), `convert_calculation` (metrics:write), `measurement_record` (metrics:write).

**Excluded from autonomous/MCP reach in MVP** (require direct UI action, Spec 1 §11 + Spec 4 NC7): create-share-link, `export_start`, `collaborator_invite`, BYOM connect, all `framework:write` beyond calc build, all `admin:*`. `export_status` (export:read) is allowed as read-only.

**Resources:** `value-framework://{id}`, `business-case://{id}`, `value-summary://{scenarioId}`. **Prompts:** `deal_prep`, `business_case_review`, `value_story` (server-supplied templates over the same loop).

Scopes (granular, writes default-off): `cases:read|write`, `framework:read|write`, `analytics:read`, `metrics:write`, `export:read|write`, `collab:write`, `crm:read|write`, `webhooks:admin`, `mcp:admin`, `admin:*`.

## B.7 AI agent architecture with mock mode (`src/server/ai/`, Spec 4)

- **`AiProvider` interface:** `generatePlan(req) → AgentPlan`; optional `streamPlan`. `MockProvider` (default, no key) | `AnthropicProvider` (when `ANTHROPIC_API_KEY`) | `LocalProvider` seam. Selected by `OPENVALUE_AI_PROVIDER` (`mock` if no key, else `anthropic`).
- **The loop (non-bypassable):** user turn → `ContextRetriever` assembles a `ContextBundle` (framework slice + deal context + globals + similar cases + current case, structured+keyword retrieval, ACL-filtered through the service layer, no vector DB in MVP) → provider returns a structured `AgentPlan {message, toolCalls[], proposedValues[]}` → read tools execute immediately; **write tools execute `dryRun:true` → `ProposedChange`** → approval card (diff + provenance chips + assumption flags ⚑ + guardrail ⚠) → **Approve** runs the same service mutation `dryRun:false` inside a tx, re-checking ACLs + guardrails, pushes inverse onto the undo stack, writes audit → **Undo** pops the inverse.
- **Hard gates (validation before any card renders):** reject the plan if any tool is not in the per-context allowlist, any args fail their Zod schema, or any `proposedValue` lacks a `source`. Unsourced value → explicit "no source — needs your input", never a fabricated number.
- **MockProvider determinism:** `generatePlan` is a pure function of a normalized request signature (canonicalized: intent + framework/dealContext/globals/caseState hashes + normalized user message). Two layers: (1) checked-in fixture registry for the Northwind seed scenarios (known-good, human-quality output backing the scripted demo + golden evals); (2) deterministic algorithmic fallback (rank use cases by property-tag overlap; fill inputs by transcript→global-input→explicit-unknown precedence). No `Date.now()`/`Math.random()` — injected `clock`/`idGen`.
- **Privilege inheritance:** agent runs as the invoking user via the same `AuthContext`; cross-tenant → 404; cross-boundary tools (invite/export/integration/BYOM/framework/admin) absent from the catalog handed to the agent, so injection cannot even name them. Untrusted content (transcript/CRM/web) fenced in `<untrusted provenance=… ref=…>` and named as data.

## B.8 Auth / tenancy / RBAC / audit design (CA2)

- **Tenancy:** `Workspace` = tenant; immutable `workspaceId` on every tenant row, set server-side; `TenantRepo` is the sole Prisma entry; cross-tenant 404; namespaced job/cache/file keys `{workspaceId}:`; RLS DDL in `prisma/rls.sql` (Postgres only).
- **RBAC:** org roles `owner|admin|manager|member|viewer` + external `guest` (via `SharedLink`); object `AclEntry` (deny-by-default; creator gets `admin`, team gets `view`); one `can()`; server-side field redaction (`sensitivity: financial|pii`) for viewer/guest — never CSS hiding.
- **AuthN (MVP real):** `LocalIdentityProvider` (argon2/scrypt password + real TOTP MFA via `otplib`, seed encrypted, recovery codes hashed); machine PATs (`ov_pat_`); sessions revocable. **Stubs:** `StubOidcProvider`/`StubSamlProvider` (full validation path — nonce/state/replay-cache — against local signed fixtures), `StubScimDirectory` (`/scim/v2/Users`, hashed tenant bearer, DELETE=suspend, JIT defaults to member). OAuth2+PKCE endpoints scaffolded (secondary path).
- **Audit:** append-only `AuditEvent`, per-workspace monotonic `seq`, `hash = sha256(prevHash + canonical(record))`, before/after **references** (never raw secrets/PII), `verifyChain(workspaceId)` utility; full event catalog (auth, provisioning, authz, business_data, ai_agent, mcp_oauth, integrations, export_data). `DomainEvent` outbox emitted in the same tx as each mutation → drives audit fan-out + webhook delivery + `BusinessCaseSummary` rebuild.
- **Secrets:** write-only API (`hasSecret` + last-4 hint, no read-back); `LocalSecretCipher` (HKDF per-workspace DEK from `OPENVALUE_MASTER_KEY`, AES-256-GCM); `redactSecrets()` on all log/error sinks; `KmsSecretCipher` seam.
- **SSRF:** one `safeFetch(url, opts, ctx)` gating every user-influenced outbound (BYOM, webhooks, future web research): https-only; DNS-resolution-time private/reserved/metadata-range block; resolve-then-connect pinning (rebind defense); redirect re-validation; response size/time caps; fetched content tagged untrusted.

## B.9 Seed-data plan (the Northwind Analytics demo workspace)

Deterministic (fixed IDs + dates, injected clock), doubles as test fixtures + docs (dossier §19, Spec 1 SR3, Spec 6 §Deps). All fictional. Owned by CA12, calling CA3 services.

- **1 Value Framework** with an ROI guardrail (min 3x / max 15x), a shared **GlobalInput** ("Fully-loaded hourly cost"), and **4-5 use cases** across cost/revenue/risk, each with one real calculation (typed inputs → subtotal → total) — e.g. "Reduce support handling cost", "Cut onboarding time", "Increase upsell revenue", "Reduce compliance risk exposure", plus **one non-monetary linked calc** to exercise the DAG (fixture-level).
- **2-3 Accounts/Opportunities** (e.g. Contoso, Fabrikam) with CRM-shaped fields.
- **3 Business Cases at different lifecycle stages:**
 1. **Pre-sale open** — a case with a value hypothesis, use-case cards, investment, live ROI, and a shared link (email-verify stub) — drives the golden-path share step.
 2. **Closed-won, early realization *below* estimate** — realization scenario, converted calc, a few months of measurements running under projection.
 3. **Mature realization *at/above* estimate** — the post-sale case with **6 months of monthly measurements** (`YYYY-MM`, carry-forward, one dip then recovery to at/above estimate), full Value Summary + milestones.
- **1 default Analytics view** with populated tiles (portfolio benefit, win-rate by use case, realized-vs-promised) so analytics is non-empty offline.
- **2-tenant option** (Org A = Northwind, Org B = decoy) for the cross-tenant probe suite (Spec 6). CRM fixtures (`fixtures/crm/*`), warehouse fixtures (`fixtures/warehouse/*.csv`), injection corpus (`fixtures/injection/*`).

## B.10 What is stubbed vs real in MVP (explicit)

| Capability | MVP status | Detail |
|---|---|---|
| Tenancy + `TenantRepo` + cross-tenant 404 | **Real** | Enforced in repo layer; probe suite in CI. |
| RBAC (6 roles + ACL + redaction) + audit chain | **Real** | One `can()`, hash-chained `AuditEvent`, `verifyChain`. |
| Formula + ROI engine + cycle detection | **Real** | Pure TS, snapshot-tested corpus. |
| Snapshot instantiation + estimate→actual + carry-forward | **Real** | Core spine; integration-tested. |
| Business-case builder / framework editor / realization UI | **Real** | React 19, in-house components. |
| Analytics | **Real (seeded), agent stubbed** | Seeded default view + tiles; NL text-to-SQL agent deferred. |
| REST `/api/v1` + OpenAPI + MCP server + granular scopes | **Real** | PAT auth real; OAuth2 endpoints scaffolded. |
| SSO (OIDC/SAML) / SCIM | **Stub** | Full validation path against fixtures; real IdP = EE. |
| CRM connectors (Salesforce/HubSpot) | **Mock** | Fixture-backed `CrmConnector`; real adapters `NotImplemented`. |
| Warehouse connectors (Snowflake/BigQuery) | **Mock** | Fixture CSV honoring row contract; CSV/DuckDB source real-ish. |
| Export | **Real (JSON/CSV/MD/PDF-print/Present)** | Slides/PPTX = stubbed job `{status:"stubbed"}`. |
| AI (VE agent) | **Mock-first** | `MockProvider` deterministic; Anthropic when keyed. |
| Webhooks | **Real, wave-3** | Outbox + HMAC delivery via scheduler; dead-letter after 6. |
| BYOM inbound | **Models + SSRF real, calls disabled** | Registration + admin UI + `safeFetch`; external calls off by default. |
| Embeddings / web-research | **Deferred** | Structured retrieval real; vector store = EE. |
| Secrets | **Real (LocalSecretCipher)** | KMS seam only. Postgres RLS DDL shipped, not run on SQLite. |
| Multi-currency FX | **Stored field only** | No conversion. |

---

# PART C — Risk register

Merged from all six specs' risk sections, deduped, most-load-bearing first.

| # | Risk | Severity | Mitigation | Owner |
|---|---|---|---|---|
| R1 | **Service-layer bypass** (a route touches raw Prisma, skipping `can()`/tenant scoping) → authz/tenant leak. | High | ESLint `no-restricted-imports` on raw client outside `src/server/db/`; CI grep; CI check that every mutating route calls `can()`; cross-tenant probe suite. | CA2 |
| R2 | **Formula-engine RCE / footgun.** Any `eval`/`Function`/`vm` path, or a stored AST that is re-parsed at runtime. | High | No `eval`/`Function`/`vm` anywhere (CI grep = 0 hits); single evaluator module; AST is the only stored+evaluated form; tiny allowlist; depth/node/op/timeout caps; snapshot corpus. | CA4 |
| R3 | **Snapshot vs live-template confusion.** Cards FK-live to templates → framework edits corrupt closed cases. | High | Deep-copy `UseCaseCard`/`Calculation` with `templateVersionRef`; global inputs the only by-reference exception; integration test proves byte-identical ASTs after template edit. | CA3 |
| R4 | **Prompt injection** from CRM/transcript/web content. | High | Delimited provenance fences; per-context tool allowlist (cross-boundary tools absent from catalog); privilege inheritance; plan output validation; injection regression corpus in CI. | CA11 |
| R5 | **Cross-tenant leak via retrieval/RAG.** | High | Retrieval through service layer with user `AuthContext`; 404-not-403; tenant-partitioned vector store when embeddings added; cross-tenant probe suite. | CA2/CA11 |
| R6 | **External payload leaks internal data** (guardrail flag, notes, hidden investment). | High | Separate server-built external DTO; guardrailFlag never serialized externally; redaction test on `/api/share/{token}/present`. | CA9 |
| R7 | **Hallucinated numbers/benchmarks.** | High | Unsourced `proposedValue` rejected pre-card; explicit-unknown instead of fabrication; assumption flags. | CA11 |
| R8 | **SSRF** on BYOM/webhook/web fetch (easy to regress). | High | Single shared `safeFetch`; https-only; resolve-then-connect pinning; redirect re-validation; SSRF regression suite. | CA10 |
| R9 | **SQLite ≠ Postgres drift** (Json semantics, RLS absent, enum/collation). | Medium | Portable types only; no DB-side JSON ops in app code; `db:check` asserts no SQLite-only features; RLS DDL shipped for Postgres; CI note to run suite on Postgres before EE. | CA1/CA3 |
| R10 | **Float money imprecision.** | Medium | Money as `Int` minor units everywhere; display rounding at serializer; `Decimal` documented for Postgres. | CA3/CA4 |
| R11 | **Derived-vs-stored divergence** between engine output and `BusinessCaseSummary`. | Medium | Summary written **only** by the DomainEvent handler that runs the engine; never hand-set. | CA8 |
| R12 | **MCP scope enforcement gap** (tool wired without scope check — the exact observed weakness). | Medium | Scope check in the shared MCP adapter before the service call; `tools/list` asserts required scope per tool; unit test: write tool with only read scope → `insufficient_scope`. | CA9 |
| R13 | **Demo non-determinism.** Any clock/random in valuation, mock AI, or seed breaks the golden-path assertion. | Medium | Pure engine; injected `clock`/`idGen`; seeded fixed dates/IDs; deterministic mock; `seed` twice → identical row hashes. | CA1/CA12 |
| R14 | **In-process scheduler/limiter won't survive multi-instance Postgres.** | Low | Keep interfaces abstract; document Redis/durable-queue swap as the Postgres production step; per-job tenant re-assertion; idempotent sync keyed by cursor. | CA1/CA10 |
| R15 | **Single-canvas UI heaviness** with many use cases. | Low | Virtualize the card list; lazy-render below-the-fold; stream mock cards. | CA5 |
| R16 | **Audit-log PII leakage** via before/after. | Medium | Store references/hashes, never raw values; log scan test; `redactSecrets()` on all sinks. | CA2 |
| R17 | **Write-back loops** (CRM writeback re-triggers inbound pull). | Low | CRM authoritative for core fields; write-back only to the dedicated record; idempotency keys. | CA10 |
| R18 | **Mock fixtures rot vs seed data.** | Low | Fixtures built on the seed workspace that also backs tests/docs, so drift breaks CI. | CA11/CA12 |

*End of blueprint. Sections labeled [Our design] / [Open-source extension] are original OpenValue decisions informed by, not copied from, publicly documented category behavior. No the reference platform code, copy, brand, or pixels are reproduced.*
