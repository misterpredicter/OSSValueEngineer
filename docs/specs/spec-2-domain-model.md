# Spec 2 — Domain-Model-First Platform (OpenValue)

**Status:** Implementation-ready. Canonical data model, schema, services, and event model for OpenValue.
**Author scope:** the domain layer — entities, relationships, snapshot semantics, estimate→actual lineage, permission/audit/event models, formula engine representation, analytics read model, seed model, state machines.
**Grounding:** every product behavior below is tagged. `[Observed/Public]` = documented in the reference platform's public docs (see dossier §12 and the internal research corpus); `[Inferred]` = reasoned from that evidence; `[Assumption]` = gap-fill; `[Our design]` / `[Open-source extension]` = original OpenValue design informed by, not copied from, category behavior. No the reference platform code, copy, brand, or pixels are reproduced. Confidence carried where the source reports it.
**Stack (fixed):** TypeScript strict; Next.js 15 App Router; Prisma on SQLite for the runnable demo (schema kept Postgres-compatible); MCP server via `@modelcontextprotocol/sdk` over HTTP in the same app; React 19; Vitest; deterministic seed. AI behind a provider abstraction with a no-key MOCK MODE. In-process job scheduler (no Redis). Boot: `npm install && npm run db:setup && npm run seed && npm run dev`.

---

## 1. Goals

1. Define one canonical schema that spans the entire value-selling lifecycle in a single object graph: **template → instance → estimate → actual**, the spine documented across the reference platform's docs. [Observed/Public — dossier §12, D§0]
2. Make **snapshot-on-instantiate** a first-class, testable property: framework edits never retro-mutate live business cases. [Observed/Public — D02]
3. Make **estimate→actual** conversion nearly free structurally: one input object with two modes, an immutable baseline, and a monthly measurement time series. [Observed/Public — D§7]
4. Represent formulas as a **stored, sandbox-evaluable AST** over named references with a cross-calculation DAG and cycle detection — never `eval`. [Observed/Public — D16, D22; sandbox: Our design — G§ formula sandbox]
5. Ship a **layered permission model** (org roles + object ACLs) and an **append-only hash-chained audit log** that exceed the observed two-tier RBAC. [Two-tier observed — D19; layering: Our design — dossier §15]
6. Define a domain **event bus** that drives audit, webhooks, analytics denormalization, and the realization loop. [Our design; grounded in observed activity signals — D§6]
7. Keep the schema **Postgres-portable**: no SQLite-only features; String-encoded enums; `Json` for AST/flexible payloads; join tables instead of scalar lists. Document the one-line provider switch. [Our design — stack constraint]
8. Provide a **deterministic seed** that doubles as test fixtures and docs examples so demo/tests/docs never drift. [Our design — dossier §19 seed strategy]

## 2. Non-goals

- **Not** the UI, the REST route handlers, the MCP wire tool definitions, or the AI provider abstraction — those are Specs 1/3/4. This spec defines the objects and services they call.
- **Not** a spreadsheet-grade FX/multi-currency conversion engine. Currency is a stored field; conversion is out of MVP. [Unknown — D§11]
- **Not** CRM/warehouse live sync wiring (connector internals) — this spec defines the *mapping tables and adapter contract*, not the Salesforce/Snowflake code. [Observed contract — D20, D21, D30]
- **Not** pooled cross-customer benchmark data (a network-effect moat OSS cannot win; do not fight it). [Inferred — dossier §18.1]
- **Not** IdP-initiated SSO, SCIM internals, or billing. Schema leaves seams; behavior is EE. [Observed floor — dossier §15]

## 3. User stories (numbered, per persona)

**Value Engineer / Admin (framework author)**
- **U1.** As a VE, I author a Value Framework once — use cases, calculations (typed inputs → formulas → subtotals → totals), property tags, global inputs, ROI guardrails — so any rep can reuse it. [Observed/Public — W1, D02/D16]
- **U2.** As a VE, I edit a use case template and existing business cases do **not** silently change; they keep the version they were instantiated from. [Observed/Public — D02]
- **U3.** As a VE, I define a global input (a shared benchmark) once and every calculation that references it resolves the same value; editing it propagates to all references. [Observed/Public — D04]
- **U4.** As a VE, I link a non-monetary calculation's primary subtotal into a monetary calculation with a distribution %, and the system refuses to create a reference cycle. [Observed/Public — D22; cycle guard: D§10]

**Account Executive (seller)**
- **U5.** As an AE, I create a business case from a CRM opportunity (or standalone), select use cases, and get a per-deal instance with quantified ROI, payback, and a timeline. [Observed/Public — W2, D05]
- **U6.** As an AE, I override input *values* per deal while the formulas stay standardized and auditable. [Observed/Public — D06]
- **U7.** As an AE, I create side-by-side scenarios (conservative/moderate/best) that share contract length and structure but carry their own input values. [Observed/Public — D08]
- **U8.** As an AE, I share a case with a buyer via an accountless email-verified link at Editor/Commenter/No-Access level. [Observed/Public — D23]

**Champion / external buyer**
- **U9.** As a champion with no account, I open a verified link, edit inputs on cards (if Editor), comment, and submit survey values that the AE reviews and accepts-or-dismisses — never auto-applied. [Observed/Public — D13, D23]

**Customer Success / Account Manager (realization)**
- **U10.** As a CSM, at close-won the same business case opens a Value Realization Scenario; the pre-sale projection becomes the immutable baseline. [Observed/Public — D09]
- **U11.** As a CSM, I convert a projection calculation to tracking: the static % is replaced by a formula over measured values, the "after" input becomes a time series, and inputs auto-rename. [Observed/Public — D11]
- **U12.** As a CSM, I enter monthly measurements (or they arrive from the warehouse) with carry-forward, and the Value Summary shows realized-vs-estimated. [Observed/Public — D10]
- **U13.** As a CSM, I annotate milestones (global + per-use-case, planned vs actual dates) to explain why benefits moved. [Observed/Public — D12]

**RevOps / Manager (analytics + governance)**
- **U14.** As RevOps, I read a flat per-opportunity summary (ROI, benefit, realized-to-date, LoD) for dashboards and CRM write-back. [Observed/Public — D27]
- **U15.** As an admin, I read an append-only audit trail of who/what/when changed any object, including agent-proposed vs approved actions. [Our design; inferred from attribution signals — D31]

**Agent / developer**
- **U16.** As an agent invoked under a user's identity, every write I attempt inherits that user's ACLs exactly and is logged with provenance; high-impact actions require explicit human approval. [Our design — dossier §9; per-user attribution observed — D25]

## 4. System requirements

- **SR1.** Single Prisma schema, one datasource, `provider = "sqlite"` for the demo with a documented switch to `"postgresql"`. All types portable. [Our design]
- **SR2.** Every row carries an immutable `workspaceId` (tenant key). Every repository query is workspace-scoped; cross-workspace reads return not-found, never an existence oracle. [Our design — dossier §15 tenant isolation]
- **SR3.** All money stored as integer **minor units** (cents) in a documented `currency`; all percentages stored as decimals in `[0,1]` unless a field says `_pct_points`. No floats for money. [Our design — deterministic engine]
- **SR4.** All time buckets are whole months as `YYYY-MM` strings; carry-forward is the default fill rule for measurements. [Observed/Public — D§10]
- **SR5.** Formula evaluation is deterministic (no clock/random/IO), sandboxed to an allowlisted pure-function AST, with node/depth/op-count/timeout caps. AI-authored formulas run the identical path. [Our design — dossier §15 formula sandbox]
- **SR6.** All domain mutations go through a service layer that emits a domain event in the same transaction as the write (transactional outbox), which feeds audit + webhooks + analytics denormalization. [Our design]
- **SR7.** Computed values (totals, ROI, payback, realized-to-date) are derived on read by the engine but **also persisted/denormalized** into a summary row for export and CRM write-back. [Observed/Public — D§9 computed-vs-stored]
- **SR8.** Snapshot integrity: a business case's calculation graph is a deep copy carrying `templateVersionRef`; there is no live FK from an instance calculation to a template calculation. [Observed/Public — D02]

---

## 5. Data model implications — the full Prisma schema

### 5.1 Portability rules baked into the schema

- **Enums:** Prisma enums are unsupported on SQLite. Every enum is a `String` with allowed values documented in a comment and validated in Zod at the service boundary. On Postgres these can be promoted to native enums with no data migration (values identical). [Our design]
- **Scalar lists (`String[]`) unsupported on SQLite** → use explicit join tables. [Our design]
- **`Json`** is supported on both (text-backed on SQLite, `jsonb` on Postgres) and is used only for the formula AST, agent payloads, event before/after blobs, and denormalized summary snapshots. [Our design]
- **Provider switch:** change `datasource.provider` from `"sqlite"` to `"postgresql"` and set `DATABASE_URL`; run `prisma migrate`. No schema edits required. Postgres-only hardening (RLS policies on `workspaceId`, native enums, `jsonb` GIN indexes) is applied via a separate `prisma/postgres-overlays.sql` documented but not run on SQLite. [Our design]

### 5.2 Schema (Prisma)

```prisma
// datasource: sqlite for demo; flip provider to postgresql for prod.
datasource db { provider = "sqlite"; url = env("DATABASE_URL") }
generator client { provider = "prisma-client-js" }

// ─────────────────────────── Identity / tenancy ───────────────────────────
// Workspace = tenant boundary. [Inferred — D "Organization/Workspace"]
model Workspace {
 id String @id @default(cuid())
 name String
 slug String @unique
 defaultCurrency String @default("USD")
 createdAt DateTime @default(now())
 updatedAt DateTime @updatedAt
 users User[]
 teams Team[]
 framework ValueFramework?
 accounts Account[]
 globalInputs GlobalInput[]
 roiGuardrail RoiGuardrail?
 propertyCategories PropertyCategory[]
 integrations IntegrationConnection[]
 dataSources DataSource[]
 dataExportJobs DataExportJob[]
 byoMcpServers ByoMcpServer[]
 auditLogs AuditLog[]
 events DomainEvent[]
 webhookEndpoints WebhookEndpoint[]
}

// [Observed/Public — D19]
model User {
 id String @id @default(cuid())
 workspaceId String
 workspace Workspace @relation(fields: [workspaceId], references: [id])
 email String
 name String?
 // orgRole ∈ owner|admin|manager|member|viewer [Our design — dossier §15]
 orgRole String @default("member")
 canEditFramework Boolean @default(false) // distinct framework-edit grant [Inferred — D32]
 isActive Boolean @default(true) // SCIM DELETE = suspend, preserve data
 createdAt DateTime @default(now())
 teamMemberships TeamMembership[]
 ownedCases BusinessCase[] @relation("caseOwner")
 aclGrants Acl[] @relation("aclPrincipal")
 mcpConnection McpConnection?
 @@unique([workspaceId, email])
 @@index([workspaceId])
}

// Team = tag, NOT a permission boundary. [Observed/Public — D19]
model Team {
 id String @id @default(cuid())
 workspaceId String
 workspace Workspace @relation(fields: [workspaceId], references: [id])
 name String
 members TeamMembership[]
 @@index([workspaceId])
}
model TeamMembership {
 teamId String
 userId String
 team Team @relation(fields: [teamId], references: [id])
 user User @relation(fields: [userId], references: [id])
 @@id([teamId, userId])
}

// Accountless buyer-side user, scoped to a shared link. [Observed/Public — D23]
model ExternalCollaborator {
 id String @id @default(cuid())
 workspaceId String
 email String
 verified Boolean @default(false)
 role String // editor|commenter [Observed/Public — D23]
 sharedLinkId String
 sharedLink SharedLink @relation(fields: [sharedLinkId], references: [id])
 @@index([workspaceId])
}

// ─────────────────────────── Object-level ACL ───────────────────────────
// (principal, objectType, objectId, permission) deny-by-default. [Our design — dossier §15]
model Acl {
 id String @id @default(cuid())
 workspaceId String
 principalUserId String
 principal User @relation("aclPrincipal", fields: [principalUserId], references: [id])
 objectType String // BusinessCase|ValueFramework|... 
 objectId String
 permission String // view|comment|edit|share|admin
 createdAt DateTime @default(now())
 @@unique([principalUserId, objectType, objectId, permission])
 @@index([workspaceId, objectType, objectId])
}

// ─────────────────────────── CRM / deal ───────────────────────────
model Account { // mirror of CRM Account [Observed/Public — D21]
 id String @id @default(cuid())
 workspaceId String
 workspace Workspace @relation(fields: [workspaceId], references: [id])
 name String
 industry String?
 numberOfEmployees Int?
 annualRevenue Int? // minor units
 accountSource String?
 description String?
 crmExternalId String? // Salesforce/HubSpot id [Inferred field — D§4]
 opportunities Opportunity[]
 @@index([workspaceId])
}

model Opportunity { // mirror of CRM Opportunity [Observed/Public — D21]
 id String @id @default(cuid())
 workspaceId String
 accountId String
 account Account @relation(fields: [accountId], references: [id])
 name String
 amountMinor Int?
 currency String @default("USD")
 closeDate DateTime?
 stage String?
 status String? // derived from CRM Is Won/Is Closed [Observed/Public — D§3]
 ownerUserId String?
 crmExternalId String?
 businessCase BusinessCase? // 1─0..1
 @@index([workspaceId, accountId])
}

// ─────────────────────────── Value Framework (templates) ───────────────────────────
model ValueFramework { // 1 per workspace [Inferred — D§2]
 id String @id @default(cuid())
 workspaceId String @unique
 workspace Workspace @relation(fields: [workspaceId], references: [id])
 version Int @default(1) // bumped on publish; snapshot ref [Our design]
 useCases UseCaseTemplate[]
 slideTemplates SlideTemplate[]
 companyContext CompanyContext?
}

model UseCaseTemplate { // reusable value story [Observed/Public — D02]
 id String @id @default(cuid())
 frameworkId String
 framework ValueFramework @relation(fields: [frameworkId], references: [id])
 name String // outcome-language
 description String?
 version Int @default(1) // snapshot ref for instantiation [Our design — D02]
 parentUseCaseId String? // variant → parent [Inferred — D§4 is_variant]
 isVariant Boolean @default(false)
 calculations Calculation[]
 properties UseCaseProperty[]
 supportingContent SupportingContent[]
 @@index([frameworkId])
}

model PropertyCategory { // Industry|Persona|Value Category|Product [Observed/Public — D03]
 id String @id @default(cuid())
 workspaceId String
 workspace Workspace @relation(fields: [workspaceId], references: [id])
 name String
 values PropertyValue[]
 @@index([workspaceId])
}
model PropertyValue {
 id String @id @default(cuid())
 categoryId String
 category PropertyCategory @relation(fields: [categoryId], references: [id])
 label String
 useCases UseCaseProperty[]
}
model UseCaseProperty { // M:N [Observed/Public — use_case_property]
 useCaseId String
 propertyValueId String
 useCase UseCaseTemplate @relation(fields: [useCaseId], references: [id])
 propertyValue PropertyValue @relation(fields: [propertyValueId], references: [id])
 @@id([useCaseId, propertyValueId])
}

// Calculation = inputs → subtotals → totals via formulas. [Observed/Public — D16]
// Used BOTH as template (useCaseId set) and as instance snapshot (useCaseCardId set).
model Calculation {
 id String @id @default(cuid())
 workspaceId String
 useCaseId String? // set when this is a TEMPLATE calc
 useCase UseCaseTemplate? @relation(fields: [useCaseId], references: [id])
 useCaseCardId String? // set when this is an INSTANCE snapshot
 useCaseCard UseCaseCard? @relation(fields: [useCaseCardId], references: [id])
 name String
 // mode ∈ projection|tracking (tracking = post-conversion) [Observed/Public — D11]
 mode String @default("projection")
 inputs CalcInput[]
 subtotals Subtotal[]
 totals Total[]
 globalRefs CalculationGlobalInput[]
 @@index([workspaceId])
}

// Input DEFINITION (template) or INSTANCE value depending on context.
model CalcInput {
 id String @id @default(cuid())
 workspaceId String
 calculationId String
 calculation Calculation @relation(fields: [calculationId], references: [id])
 refName String // stable identifier used in formula AST [Our design — named refs]
 displayName String
 // type ∈ Number|Currency|Percentage|Duration|Text [Observed/Public — D16]
 type String
 unit String?
 defaultValue Float?
 presets String? // JSON array of presets (portable) [Observed/Public — presets]
 highlighted Boolean @default(false)
 // instance-only fields (null on template):
 // category ∈ ReadilyAvailable|Internal|ImprovementMetric [Observed/Public — D06]
 category String?
 valueNumber Float?
 // mode ∈ constant|timeseries (the estimate→actual unifier) [Observed/Public — D§7]
 valueMode String @default("constant")
 locked Boolean @default(false) // improvement metrics locked by default [Observed/Public — D06]
 ownerKind String? // collaborator|company_logo|prospect_logo [Observed/Public — D13]
 ownerRef String?
 source String?
 globalInputId String? // link to shared benchmark [Observed/Public — D04]
 globalInput GlobalInput? @relation(fields: [globalInputId], references: [id])
 // Linked-input DAG edge: this input is fed by another calc's primary subtotal.
 linkedFromSubtotalId String?
 linkedFromSubtotal Subtotal? @relation("linkedInput", fields: [linkedFromSubtotalId], references: [id])
 distributionPct Float? // 0..1, siblings sum to 1.0 ±0.0001 [Observed/Public — D22]
 note Note?
 measurements Measurement[] // populated when valueMode=timeseries [Observed/Public — D10]
 projectionSnapshot Json? // frozen pre-sale projected % + baseline for variance [Observed/Public — D§7]
 @@index([calculationId])
 @@index([workspaceId])
}

model Subtotal {
 id String @id @default(cuid())
 calculationId String
 calculation Calculation @relation(fields: [calculationId], references: [id])
 name String
 refName String
 ast Json // stored formula AST over named refs [Our design — D16]
 isPrimary Boolean @default(false) // non-monetary primary subtotal [Observed/Public — D22]
 linkedInputs CalcInput[] @relation("linkedInput")
}
model Total {
 id String @id @default(cuid())
 calculationId String
 calculation Calculation @relation(fields: [calculationId], references: [id])
 name String
 refName String
 ast Json
 shownOnCard Boolean @default(true)
}

// Org-scoped shared benchmark/assumption node. [Observed/Public — D04]
model GlobalInput {
 id String @id @default(cuid())
 workspaceId String
 workspace Workspace @relation(fields: [workspaceId], references: [id])
 name String
 type String // same type set as CalcInput
 valueNumber Float?
 // benchmark specialization (nullable) [Inferred — D§8]
 isBenchmark Boolean @default(false)
 sourceUrl String?
 sampleSize Int?
 asOfDate DateTime?
 references CalculationGlobalInput[]
 inputLinks CalcInput[]
 @@index([workspaceId])
}
model CalculationGlobalInput { // M:N [Observed/Public — calculation_global_input]
 calculationId String
 globalInputId String
 calculation Calculation @relation(fields: [calculationId], references: [id])
 globalInput GlobalInput @relation(fields: [globalInputId], references: [id])
 @@id([calculationId, globalInputId])
}

model RoiGuardrail { // org min/max, internal-only soft warning [Observed/Public — D15]
 id String @id @default(cuid())
 workspaceId String @unique
 workspace Workspace @relation(fields: [workspaceId], references: [id])
 minRoi Float?
 maxRoi Float?
}

model SlideTemplate { // [Observed/Public — D§4]
 id String @id @default(cuid())
 frameworkId String
 framework ValueFramework @relation(fields: [frameworkId], references: [id])
 name String
 layout Json
}
model CompanyContext { // enablement corpus for AI grounding [Observed/Public — D18]
 id String @id @default(cuid())
 frameworkId String @unique
 framework ValueFramework @relation(fields: [frameworkId], references: [id])
 body String
 resources SupportingContent[]
}
model SupportingContent { // reusable proof attached to template [Observed/Public — D§8]
 id String @id @default(cuid())
 workspaceId String
 useCaseId String?
 useCase UseCaseTemplate? @relation(fields: [useCaseId], references: [id])
 companyContextId String?
 companyContext CompanyContext? @relation(fields: [companyContextId], references: [id])
 kind String // case_study|research|statistic|benchmark|whitepaper
 title String
 url String?
 @@index([workspaceId])
}

// ─────────────────────────── Business Case (instances) ───────────────────────────
model BusinessCase { // per-deal instance [Observed/Public — D05]
 id String @id @default(cuid())
 workspaceId String
 opportunityId String? @unique // 1─0..1; null = standalone [Observed/Public — D§9]
 opportunity Opportunity? @relation(fields: [opportunityId], references: [id])
 name String
 ownerUserId String
 owner User @relation("caseOwner", fields: [ownerUserId], references: [id])
 currency String @default("USD")
 contractLengthMonths Int @default(12) // fixed across standard scenarios [Observed/Public — D08]
 frameworkVersionRef Int // snapshot: version instantiated from [Observed/Public — D02]
 // lifecycle ∈ draft|editing|saved|shared|closed_won|realization_active|renewal|closed_lost|archived
 lifecycle String @default("draft") // see §9 state machine
 levelOfDetail String @default("LOW") // LOW|MEDIUM|HIGH [Observed/Public — D27]
 valueHypothesis ValueHypothesis?
 dealContext DealContext?
 scenarios Scenario[]
 comments Comment[]
 sharedLinks SharedLink[]
 survey CustomerSurvey?
 summary BusinessCaseSummary?
 createdAt DateTime @default(now())
 updatedAt DateTime @updatedAt
 @@index([workspaceId])
}

model ValueHypothesis { // qualitative narrative, first tab [Observed/Public — D17]
 id String @id @default(cuid())
 businessCaseId String @unique
 businessCase BusinessCase @relation(fields: [businessCaseId], references: [id])
 templateKind String? // value_framework|three_whys|command_of_message analog [Observed/Public]
 body String
}
model DealContext { // AI grounding memory [Observed/Public — D18]
 id String @id @default(cuid())
 businessCaseId String @unique
 businessCase BusinessCase @relation(fields: [businessCaseId], references: [id])
 accountOverview String?
 notes String?
 contextQuality Int @default(0) // 0..3 meter [Observed/Public — D18]
 transcripts CallTranscript[]
}
model CallTranscript { // provider source-tagged [Observed/Public — D18]
 id String @id @default(cuid())
 dealContextId String
 dealContext DealContext @relation(fields: [dealContextId], references: [id])
 provider String // gong|chorus|fathom|zoom|attention|momentum
 externalId String?
 body String
 provenance String @default("transcript") // provenance tag for prompts [Our design — dossier §9]
}

model Scenario { // baseline | alternative | realization [Observed/Public — D08]
 id String @id @default(cuid())
 workspaceId String
 businessCaseId String
 businessCase BusinessCase @relation(fields: [businessCaseId], references: [id])
 name String
 // kind ∈ baseline|alternative|realization [Observed/Public — D08/D09]
 kind String @default("baseline")
 isRealization Boolean @default(false)
 contractTerms Json? // realization scenarios carry own terms [Observed/Public — D09]
 useCaseCards UseCaseCard[]
 investment Investment?
 timeline Timeline?
 milestones Milestone[]
 valueSummary ValueSummary?
 @@index([businessCaseId])
}

// Instantiated snapshot of a UseCaseTemplate inside a scenario. [Observed/Public — D02]
model UseCaseCard {
 id String @id @default(cuid())
 workspaceId String
 scenarioId String
 scenario Scenario @relation(fields: [scenarioId], references: [id])
 templateUseCaseId String // provenance pointer (NOT a live FK dependency)
 templateVersionRef Int // exact version snapshotted [Observed/Public — D02]
 name String
 description String?
 calculations Calculation[] // deep-copied snapshot of template calcs
 startMonth Int? // timeline start (months from case start) [Observed/Public — D28]
 endMonth Int? // no range ⇒ excluded from totals [Observed/Public — dossier §6]
 @@index([scenarioId])
}

model Investment { // fee rows × year columns [Observed/Public — D07]
 id String @id @default(cuid())
 scenarioId String @unique
 scenario Scenario @relation(fields: [scenarioId], references: [id])
 fees InvestmentFee[]
}
model InvestmentFee {
 id String @id @default(cuid())
 investmentId String
 investment Investment @relation(fields: [investmentId], references: [id])
 name String
 feeType String // recurring|one_time (one_time = year 1 only) [Observed/Public — D07]
 interval String // yearly|monthly
 yearValues Json // [{year:1,minor:...}] portable [Observed/Public — D07]
}

model Timeline { // month-grained [Observed/Public — D28]
 id String @id @default(cuid())
 scenarioId String @unique
 scenario Scenario @relation(fields: [scenarioId], references: [id])
 phases Phase[]
 rampPhases RampPhase[]
}
model Phase { // non-overlapping [Observed/Public — D28]
 id String @id @default(cuid())
 timelineId String
 timeline Timeline @relation(fields: [timelineId], references: [id])
 name String
 startMonth Int
 endMonth Int
}
model RampPhase { // % of benefit realized 1..100 [Observed/Public — D14]
 id String @id @default(cuid())
 timelineId String
 timeline Timeline @relation(fields: [timelineId], references: [id])
 startMonth Int
 endMonth Int
 rampPct Float @default(1.0) // 0..1
}

model CustomerSurvey { // buyer input collection, review workflow [Observed/Public — D13]
 id String @id @default(cuid())
 businessCaseId String @unique
 businessCase BusinessCase @relation(fields: [businessCaseId], references: [id])
 responses SurveyResponse[]
}
model SurveyResponse {
 id String @id @default(cuid())
 surveyId String
 survey CustomerSurvey @relation(fields: [surveyId], references: [id])
 inputRefName String
 submittedValue Float
 attributedTo String? // collaborator email/avatar [Observed/Public — D13]
 comment String?
 // status ∈ pending|accepted|dismissed (never auto-applied) [Observed/Public — D13]
 status String @default("pending")
}

// ─────────────────────────── Value Realization (actuals) ───────────────────────────
// Improvement Metric = the tracked "after" input after conversion. [Observed/Public — D11]
model Measurement { // monthly actual, carry-forward [Observed/Public — D10]
 id String @id @default(cuid())
 workspaceId String
 calcInputId String
 calcInput CalcInput @relation(fields: [calcInputId], references: [id])
 month String // YYYY-MM
 value Float
 // source ∈ manual|warehouse|customer_reported [Observed/Public — D10]
 source String @default("manual")
 warehouseMappingId String?
 warehouseMapping WarehouseMetricMapping? @relation(fields: [warehouseMappingId], references: [id])
 createdAt DateTime @default(now())
 @@unique([calcInputId, month])
 @@index([workspaceId])
}

model Milestone { // planned vs actual [Observed/Public — D12]
 id String @id @default(cuid())
 workspaceId String
 scenarioId String
 scenario Scenario @relation(fields: [scenarioId], references: [id])
 name String
 scope String // global|use_case [Observed/Public — D12]
 startMonth String // YYYY-MM
 plannedEndMonth String
 endMonth String? // actual, null until achieved
 useCases MilestoneUseCase[]
 @@index([scenarioId])
}
model MilestoneUseCase { // M:N [Observed/Public — milestone_use_case]
 milestoneId String
 useCaseCardId String
 milestone Milestone @relation(fields: [milestoneId], references: [id])
 @@id([milestoneId, useCaseCardId])
}

model ValueSummary { // computed realization dashboard, persisted [Observed/Public — D09]
 id String @id @default(cuid())
 scenarioId String @unique
 scenario Scenario @relation(fields: [scenarioId], references: [id])
 realizedToDateMinor Int @default(0)
 estimatedToDateMinor Int @default(0)
 perUseCase Json // breakdown snapshot
 overTime Json // [{month, realizedMinor, estimatedMinor}]
 computedAt DateTime @default(now())
}

// ─────────────────────────── Evidence ───────────────────────────
model Note { // permanent input justification [Observed/Public — D06/D§8]
 id String @id @default(cuid())
 calcInputId String @unique
 calcInput CalcInput @relation(fields: [calcInputId], references: [id])
 body String
 citationUrl String?
}

// ─────────────────────────── Collaboration ───────────────────────────
model Comment { // threaded, targeted [Observed/Public — D26]
 id String @id @default(cuid())
 workspaceId String
 businessCaseId String
 businessCase BusinessCase @relation(fields: [businessCaseId], references: [id])
 authorLabel String // internal user or external collaborator display
 body String
 targetKind String // section|use_case_card|input [Observed/Public — D26]
 targetId String
 parentCommentId String?
 resolved Boolean @default(false)
 createdAt DateTime @default(now())
 @@index([businessCaseId])
}
model SharedLink { // link-scoped external access [Observed/Public — D23]
 id String @id @default(cuid())
 workspaceId String
 businessCaseId String
 businessCase BusinessCase @relation(fields: [businessCaseId], references: [id])
 token String @unique
 // accessLevel ∈ editor|commenter|no_access [Observed/Public — D23]
 accessLevel String @default("no_access")
 collaborators ExternalCollaborator[]
 createdAt DateTime @default(now())
 @@index([businessCaseId])
}

// ─────────────────────────── Integrations / data ───────────────────────────
model IntegrationConnection { // per-user connected tool [Observed/Public — D19]
 id String @id @default(cuid())
 workspaceId String
 workspace Workspace @relation(fields: [workspaceId], references: [id])
 kind String // salesforce|hubspot|call_recorder|slack|seismic
 config Json // NO secrets here; secrets in write-only secret store
 createdAt DateTime @default(now())
 @@index([workspaceId])
}
model DataSource { // warehouse connection [Observed/Public — D30]
 id String @id @default(cuid())
 workspaceId String
 workspace Workspace @relation(fields: [workspaceId], references: [id])
 kind String // snowflake|bigquery|postgres|duckdb|sheets [Open-source extension]
 config Json
 mappings WarehouseMetricMapping[]
 @@index([workspaceId])
}
model WarehouseMetricMapping { // (scenario,input) ← metric [Observed/Public — D20]
 id String @id @default(cuid())
 workspaceId String
 dataSourceId String
 dataSource DataSource @relation(fields: [dataSourceId], references: [id])
 scenarioId String
 calcInputId String
 mappedMetric String // external metric id
 mode String // sync mode
 measurements Measurement[]
 @@index([workspaceId])
}
model DataExportJob { // flat 27-col export [Observed/Public — D27]
 id String @id @default(cuid())
 workspaceId String
 workspace Workspace @relation(fields: [workspaceId], references: [id])
 target String // bigquery|snowflake|sheets|csv [csv: Open-source extension]
 writeMode String // incremental|full|upsert
 schedule String?
 status String @default("idle") // idle|running|complete|failed
 lastRunAt DateTime?
 @@index([workspaceId])
}
model McpConnection { // per-user OAuth to OpenValue MCP [Observed/Public — D25]
 id String @id @default(cuid())
 userId String @unique
 user User @relation(fields: [userId], references: [id])
 scopes String // space-delimited granular scopes [Our design — dossier §10]
 authorizedAt DateTime @default(now())
 refreshRotatedAt DateTime?
 hardExpiryAt DateTime // 90-day max [Observed/Public — D25]
}
model ByoMcpServer { // org-registered external MCP [Observed/Public — D29]
 id String @id @default(cuid())
 workspaceId String
 workspace Workspace @relation(fields: [workspaceId], references: [id])
 url String
 authKind String // none|api_key|oauth2
 config Json
}

// ─────────────────────────── Agent / audit / events ───────────────────────────
model AgentConversation { // AI session persistence [Inferred — D§ agent]
 id String @id @default(cuid())
 workspaceId String
 userId String
 surface String // value_engineer|framework_copilot|analytics_agent
 scopeType String // BusinessCase|ValueFramework|Insights
 scopeId String?
 createdAt DateTime @default(now())
 actions AgentAction[]
}
model AgentAction { // proposed→approved→executed→reverted [Our design — dossier §9]
 id String @id @default(cuid())
 workspaceId String
 conversationId String
 conversation AgentConversation @relation(fields: [conversationId], references: [id])
 toolName String
 argsHash String
 promptHash String?
 provenance String // user_authored|crm|transcript|web_research|byom_tool
 // status ∈ proposed|approved|rejected|executed|reverted [Our design]
 status String @default("proposed")
 actingUserId String // agent acts AS invoking user [Our design — dossier §9]
 createdAt DateTime @default(now())
}

// Append-only, hash-chained. [Our design — dossier §15; inferred from D31]
model AuditLog {
 id String @id @default(cuid())
 workspaceId String
 workspace Workspace @relation(fields: [workspaceId], references: [id])
 seq Int // per-workspace monotonic
 actorKind String // user|agent|system|sync
 actorId String?
 action String
 entityType String
 entityId String
 before Json?
 after Json?
 source String // ui|mcp|sync|crm|seed
 prevHash String?
 hash String // sha256(prevHash + canonical(row))
 createdAt DateTime @default(now())
 @@unique([workspaceId, seq])
 @@index([workspaceId, entityType, entityId])
}

// Transactional outbox event; drives audit, webhooks, analytics. [Our design — SR6]
model DomainEvent {
 id String @id @default(cuid())
 workspaceId String
 workspace Workspace @relation(fields: [workspaceId], references: [id])
 type String // business_case.created|calculation.updated|...
 entityType String
 entityId String
 payload Json
 dispatched Boolean @default(false)
 createdAt DateTime @default(now())
 @@index([workspaceId, dispatched])
}
model WebhookEndpoint { // signed HMAC delivery [Our design — dossier §10]
 id String @id @default(cuid())
 workspaceId String
 workspace Workspace @relation(fields: [workspaceId], references: [id])
 url String
 secretRef String // pointer to secret store, not the secret
 eventTypes String // space-delimited subscription filter
 active Boolean @default(true)
}

// ─────────────────────────── Analytics read model ───────────────────────────
// Denormalized 1-row-per-opportunity summary. [Observed/Public — D27]
model BusinessCaseSummary {
 id String @id @default(cuid())
 workspaceId String
 businessCaseId String @unique
 businessCase BusinessCase @relation(fields: [businessCaseId], references: [id])
 accountName String?
 ownerName String?
 currency String
 annualBenefitMinor Int @default(0)
 annualInvestmentMinor Int @default(0)
 roi Float? // 1 decimal
 paybackMonths Int?
 contractLengthMonths Int
 useCaseCount Int @default(0)
 levelOfDetail String
 numberOfVisits Int @default(0)
 externalCollaborators Int @default(0)
 scenarioMode String?
 valueRealizedToDateMinor Int @default(0)
 status String?
 stage String?
 url String?
 createdAt DateTime
 updatedAt DateTime
 @@index([workspaceId])
}
```

### 5.3 Snapshot semantics (template → instance)

**Rule.** Instantiating a use case into a business case is a **deep copy**, never a live foreign key. [Observed/Public — D02: "changes to use cases don't automatically update existing business cases."]

Mechanism `instantiateUseCase(scenarioId, templateUseCaseId)`:
1. Read `UseCaseTemplate` + its `Calculation`/`CalcInput`/`Subtotal`/`Total`/`CalculationGlobalInput` at its current `version`.
2. Create a `UseCaseCard` with `templateUseCaseId` (provenance pointer only) and `templateVersionRef = template.version`.
3. Deep-copy each `Calculation` with `useCaseCardId` set (and `useCaseId` null), copying inputs (as instance values: `category`, `valueNumber`, `valueMode`, `locked`, formulas by AST), subtotals, totals.
4. **Global inputs are the one exception** and are resolved *by reference*: an instance `CalcInput.globalInputId` points at the shared org node so an edit to a benchmark propagates. Everything else is frozen. [Observed/Public — D04]
5. Store `frameworkVersionRef` on the `BusinessCase` for audit and "what changed since instantiation" diffs. [Our design]

**Invariant (tested):** editing a `UseCaseTemplate` and re-reading any pre-existing `UseCaseCard` yields byte-identical calculation ASTs. A "template updated — offer re-sync?" diff is an explicit, user-initiated action, never automatic. [Our design — extends D02]

### 5.4 Estimate → actual lineage (the core spine)

One `CalcInput` row carries both projection and actuals via `valueMode ∈ {constant, timeseries}` plus a `Measurement` child table. [Observed/Public — D§7, D10, D11]

Conversion `convertCalculationToTracking(calculationId)` (one-way):
1. Set `Calculation.mode = "tracking"`.
2. For the "after" input: freeze `projectionSnapshot = { projectedPct, baselineValue, formulaAstBefore }`; set `valueMode = "timeseries"`; rename `displayName` ("Expected Tickets/Day (After)" → "Measured Tickets/Day"). [Observed/Public — D11]
3. Swap the subtotal AST: the static projected `%` node is replaced by a node computing **actual improvement from the measured value against the immutable baseline**. Baseline input stays `constant`. [Observed/Public — D11]
4. Thereafter each month a `Measurement` (`source ∈ manual|warehouse|customer_reported`) records the real value with **carry-forward**: the last set value applies to all later months until changed. [Observed/Public — D10]
5. `ValueSummary` recomputes realized-to-date, per-use-case, over-time; the estimate curve overlay is a display toggle ("narrative choice"), and both projected and derived-actual % are retained for variance. [Observed/Public — D§7]

Realization is modeled as a **sibling `Scenario`** (`kind = "realization"`, `isRealization = true`) inside the same business case, sharing structure with the baseline. [Observed/Public — D09]

### 5.5 Formula / calculation representation

- **Representation = stored AST (`Json`), not a raw string.** Each `Subtotal`/`Total` stores a typed AST over **named references** (`{ kind: "ref", refName }`, `{ kind: "num", value }`, `{ kind: "binop", op, left, right }`, `{ kind: "call", fn, args }`). A human-readable string is *derived* from the AST for display ("formula bar for humans"), never parsed at runtime. This avoids an injection surface and makes formulas diffable. [Our design — grounded in D16 named-reference formulas; sandbox rationale dossier §15]
- **Named references** resolve within a calculation to `CalcInput.refName`, `Subtotal.refName`, and workspace-level `GlobalInput.name`. Resolution is workspace-scoped; a ref to another workspace's node is a hard error. [Our design]
- **Allowlisted functions only:** `+ - * / ( )`, `min`, `max`, `round`, `clamp`. No IO, clock, or random — determinism guaranteed. [Our design — SR5]
- **Linked-input DAG.** A `CalcInput.linkedFromSubtotalId` edge means one calculation's primary subtotal feeds another calc's input, split by `distributionPct` (sibling distributions sum to 1.0 ±1e-4). This forms a **cross-calculation DAG**. [Observed/Public — D22]
- **Cycle detection.** Before persisting any linked-input edge or formula ref, the engine builds the dependency graph (input → subtotal → total → linked input → downstream calc) and runs a topological sort; a back edge is rejected with the offending cycle path. Evaluation order is the topo order; per-node memoization. Depth/op-count/timeout caps abort pathological graphs. [Observed/Public requirement — D§10; algorithm: Our design]
- **AI-authored formulas run the identical validate→AST→topo→evaluate path** — no separate trust tier. [Our design — dossier §15]

## 6. API implications

(Behavioral contract for Spec 3's REST/MCP layer; this spec owns the service methods those handlers call.)

- **Service layer is the only writer.** Every mutation: `authorize → validate(Zod) → mutate(prisma.$transaction) → emit DomainEvent (same tx) → return`. Handlers/MCP tools are thin. [Our design — SR6]
- **CRM-anchored + standalone creation:** `createCaseFromOpportunity(opportunityId)` and `createStandaloneCase()`. [Observed/Public — D§9]
- **Computed-view read** distinct from raw entity reads: `getBusinessCaseView(id)` returns entities + engine-computed totals/ROI/payback; `BusinessCaseSummary` is the persisted denormalization for export. [Observed/Public — D§9]
- **Calculation-builder methods** are first-class (not UI-only): `buildCalculation`, `editCalculation`, `linkInputToGlobal`, `convertCalculationToTracking`. [Observed/Public — D25]
- **Measurement write API** in two shapes: mapping-based warehouse sync (`WarehouseMetricMapping` → scheduled job) and direct `writeMeasurement(calcInputId, month, value, source)`. [Observed/Public — D§9]
- **Async export jobs** with status polling (`DataExportJob.status`). [Observed/Public — D27]
- **Idempotency + provenance:** every mutation accepts an `Idempotency-Key`; agent-originated writes carry `AgentAction` provenance. [Our design — dossier §10]

## 7. UI implications

- The **same business case** renders as editor and linear "Present" deck (mode toggle, not export). Schema supports this: one object graph, per-tab external-visibility flags derive from `SharedLink.accessLevel`. [Observed/Public — dossier §13]
- **Formula bar for humans**: UI renders the derived plain-language trail from the AST; raw AST never shown. [Our design — dossier §13]
- **Suggestion-beside-original + draft→review**: `SurveyResponse.status` and `AgentAction.status` back the accept/reject and batch-approve UX; no silent overwrite. [Observed/Public — D13; agent draft: Our design]
- **Snapshot diff surface**: because instances are frozen, the UI can offer an explicit "template changed since you instantiated — review diff" affordance driven by `templateVersionRef` vs current `version`. [Our design]
- **Context Quality Meter** reads `DealContext.contextQuality` (0..3). [Observed/Public — D18]

## 8. Analytics read model

- **Write model** = the normalized graph above. **Read model** = `BusinessCaseSummary` (one row per opportunity, ~the observed 27 columns), rebuilt by an event handler on `business_case.*`, `calculation.updated`, `measurement.written`, `value_realization.*`. [Observed/Public — D27; event-driven rebuild: Our design]
- **Views/Tiles** (named tabs of charts/tables) are a thin config layer over `BusinessCaseSummary` and measurement time series; the NL analytics agent is a text-to-SQL layer over this read model (EE). The *domain schema*, not the BI engine, is the differentiator. [Observed/Public — D24; positioning dossier §14]
- **Level of Detail** (`LOW|MEDIUM|HIGH`) is a computed maturity score persisted on the case and summary. [Observed/Public — D27]
- Analytics reads never touch the write model directly — this keeps the summary the single BI/CRM-export contract. [Our design]

## 9. State machines

### 9.1 Business Case lifecycle

```
draft ──(AI/manual summary saved)──▶ editing ──(save)──▶ saved
saved ──(share link created)──▶ shared ──▶ saved (reversible)
saved/shared ──(opportunity Is Won)──▶ closed_won
closed_won ──(open realization scenario)──▶ realization_active
realization_active ──(renewal/upsell window)──▶ renewal ──▶ (new case: draft)
saved/shared ──(opportunity Is Lost)──▶ closed_lost
any ──(admin)──▶ archived
```
- `draft → editing → saved` states are observed. [Observed/Public — D05]
- `closed_won → realization_active → renewal` is the realization lifecycle. [Observed/Public — D09]
- `closed_won` / `closed_lost` are **derived from the linked Opportunity** (`Is Won`/`Is Closed`) rather than an independent enum where a CRM is connected; standalone cases transition manually. [Observed/Public — D§3; standalone: Our design]
- Guard: entering `realization_active` requires exactly one `Scenario` with `isRealization = true`. [Our design]

### 9.2 Value realization / calculation-conversion

```
Calculation: projection ──convert (one-way)──▶ tracking
Measurement: empty ──enter month M──▶ set(M) ──carry-forward──▶ applies to >M
 set(M) ──scheduled warehouse sync──▶ may overwrite(M)
Milestone: planned(start, plannedEnd) ──record actual──▶ achieved(endMonth set)
Scenario: baseline ──duplicate──▶ alternative ; baseline ──accompanied by──▶ realization
SharedLink: no_access ◀▶ commenter ◀▶ editor (downgrade recommended post-close)
Export: idle ──run──▶ running ──▶ complete | failed
McpToken: authorized ──▶ access(short-lived, auto-renew) ──▶ refresh(rotates, 30d idle)
 ──▶ hard cap 90d ──▶ re-auth
AgentAction: proposed ──approve──▶ executed ──▶ (reverted) | proposed ──reject──▶ rejected
```
All non-agent transitions above are [Observed/Public — D09/D10/D11/D12/D23/D25]; `AgentAction` states are [Our design — dossier §9].

## 10. Test plan (Vitest, deterministic)

1. **Snapshot integrity (U2):** instantiate a use case; edit the template; assert the card's calculation ASTs are byte-identical; assert an explicit diff API reports the delta. [Observed/Public — D02]
2. **Global-input propagation (U3):** edit a `GlobalInput`; assert every referencing instance input resolves the new value in the *same* transaction's event. [Observed/Public — D04]
3. **Estimate→actual (U11/U12):** build a projection calc; convert; enter measurements across 3 months with a gap; assert carry-forward and that `ValueSummary.realizedToDate` matches a hand-computed figure; assert baseline immutable and `projectionSnapshot` retained. [Observed/Public — D§7]
4. **Formula engine:** golden AST-eval fixtures (currency, percentage, duration, linked-input distribution summing to 1.0); reject a distribution summing to 0.98; reject a cycle with the printed path; assert timeout/op-count caps fire. [Observed/Public — D16/D22; caps: Our design]
5. **Determinism:** evaluate the same case twice; assert identical minor-unit outputs (no float drift in money). [Our design — SR3]
6. **Permissions:** `member` cannot edit another user's case; ACL grant enables it; `viewer` gets server-side field redaction; cross-workspace read returns not-found (no oracle). [Our design — dossier §15]
7. **Audit chain:** perform N mutations; assert `AuditLog.seq` is gapless and each `hash` chains from `prevHash`; tamper with one row and assert chain verification fails. [Our design]
8. **Event → read model:** mutate a case; assert a `DomainEvent` was written in-tx and the `BusinessCaseSummary` rebuilt to expected columns. [Our design]
9. **State machine:** assert illegal transitions (e.g. `draft → renewal`) throw; `closed_won` requires a won opportunity or manual override. [Observed/Public — D§3]
10. **Seed determinism:** run seed twice into a fresh DB; assert identical row hashes (fixed IDs/dates). [Our design]

## 11. Risks

- **R1. Snapshot bloat.** Deep-copying every calculation per case grows the DB. *Mitigation:* AST is compact `Json`; copy is per-scenario, bounded by use-case count; acceptable for MVP scale. [Our design]
- **R2. Formula-engine footguns.** A stored AST is safe only if the *only* code path is the sandbox. *Mitigation:* no `eval`/`Function` anywhere; single evaluator module; CI test that greps for banned calls. [Our design — dossier §15]
- **R3. Cycle detection gaps** across global-input + linked-input edges. *Mitigation:* one unified graph builder covering all edge kinds; property-test with random graphs. [Observed/Public requirement — D§10]
- **R4. SQLite→Postgres drift** (Json semantics, case-insensitive collation). *Mitigation:* portable types only, CI matrix runs the suite on both providers before release. [Our design]
- **R5. Derived-vs-stored divergence** between engine output and `BusinessCaseSummary`. *Mitigation:* summary is *only* written by the event handler that runs the engine; never hand-set. [Our design]
- **R6. Realization scenario ambiguity** if multiple realization scenarios appear. *Mitigation:* DB-level guard + state-machine invariant of exactly one. [Our design]

## 12. Dependencies

- Prisma + `@prisma/client`; SQLite (demo) / Postgres (prod).
- Zod for boundary validation of String-encoded enums and AST shape.
- A pure TS formula-engine module (no external eval lib) — owned by this spec, consumed by Spec 3 (MCP) and Spec 1 (UI).
- In-process job scheduler abstraction (Spec 4) for warehouse sync + export + webhook dispatch + summary rebuild. This spec defines the *event* it drains, not the scheduler.
- AI provider abstraction (Spec 4) writes `AgentConversation`/`AgentAction`; this spec owns those tables' shape.
- Seed script (this spec) is the shared fixture for all specs' tests.

## 13. MVP version

Smallest coherent loop, single team, offline. [Our design — dossier §19]
- Entities: Workspace, User (roles only, no ACL UI), Account, Opportunity, ValueFramework, UseCaseTemplate, PropertyCategory/Value, Calculation, CalcInput, Subtotal, Total, GlobalInput, RoiGuardrail, BusinessCase, Scenario, UseCaseCard, Investment, Timeline/Phase/RampPhase, Measurement, Milestone, ValueSummary, Note, Comment, SharedLink, ExternalCollaborator, BusinessCaseSummary, AuditLog, DomainEvent.
- Behaviors: framework authoring → snapshot instantiation → scenarios → HTML/PDF share → realization scenario → convert calc → monthly measurements → value summary. Formula engine + cycle detection + audit chain + event→summary rebuild fully in MVP.
- **Out of MVP:** AI agent tables wired to a real model (schema present, mock only), CRM/warehouse/call live sync (mapping tables present, no connectors), SSO/SCIM, analytics dashboards/NL agent, use-case *variants* + full property-driven AI relevance, multi-currency FX, webhooks delivery (endpoint table present, no dispatch). [Our design — dossier §19]

## 14. Ambitious version

- Full **framework-as-code**: round-trippable YAML/JSON export/import of the entire framework (use cases, calcs, ASTs, global inputs, guardrails), Git-diffable across quarters — the open-schema-as-standard moat. [Open-source extension — dossier §16/§19]
- **Warehouse-native realization** across Snowflake/BigQuery/Postgres/DuckDB with the `(account, metric, period)` view contract + a dbt package, running inside the customer's infra. [Open-source extension — dossier §11]
- **Object-level ACL hierarchy** (`owner|admin|manager|member|viewer|guest` + per-object grants) with Postgres RLS backstop and per-tenant partitioned RAG store. [Our design — dossier §15]
- **Signed outbound webhooks** (HMAC-SHA256, at-least-once, DLQ) for `business_case.*`, `calculation.updated`, `export.completed`, `account.metric_ingested`, `value_realization.milestone_reached`. [Our design — dossier §10]
- **Bitemporal audit / time-travel** reads of a case "as of" any month, powered by the immutable measurement series + hash-chained log. [Our design]
- **Pluggable neutral benchmark packs** as installable `GlobalInput` bundles. [Open-source extension — dossier §16]

## 15. Open-source extension opportunities

1. **Value-model schema as an interchange standard** — publish this schema (versioned) with import/export so CRMs/warehouses/agents read/write it; the single best moat OSS can win. [Inferred — dossier §18.2/§19.1]
2. **Postgres/DuckDB/Parquet warehouse sources + dbt package** so a self-hoster is never forced onto a cloud warehouse — a data-residency selling point SaaS cannot match. [Open-source extension — dossier §11]
3. **CSV/JSON/REST export** alongside warehouse sync (the observed surface only warehouse-syncs) via `DataExportJob.target = "csv"`. [Open-source extension — dossier §11]
4. **Framework-as-code files** (git-tracked, full history) making value IP portable — lock-in as a non-feature. [Open-source extension — dossier §16]
5. **Open, forkable formula-function registry** so the community extends the allowlisted function set without touching the sandbox core. [Our design]
6. **Local/no-auth MCP mode** for air-gapped deployments where every entity above is an agent tool under per-user attribution. [Open-source extension — dossier §10]

---

*Sections labeled [Our design] / [Open-source extension] are original OpenValue design informed by, not copied from, publicly documented category behavior. [Observed/Public] claims trace to the internal research corpus (D01–D32) and the product dossier §12/§15. No the reference platform code, copy, brand, or pixels are reproduced.*
