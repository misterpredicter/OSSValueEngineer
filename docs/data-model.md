# OpenValue data model (as-built)

The authoritative source is `prisma/schema.prisma` (833 lines, frozen). This document
describes the domain model that was actually built and committed, not the pre-build specs.
Where a spec conflict was resolved during the build, the resolution is noted with a pointer
to `docs/implementation-blueprint.md` PART A. Where a field or entity is an intentional MVP
stub, that is called out (blueprint §B.10).

Evidence tags follow the specs: `[Observed/Public]` = documented category behavior;
`[Inferred]` = reasoned from evidence; `[Our design]` = an original OpenValue decision;
`[Open-source extension]` = OSS-specific addition.

## Portability rules (why the schema looks the way it does)

The schema is written to a strictly portable Prisma subset so a one-line provider switch
moves it from the SQLite demo to Postgres with no schema edits. These constraints shape
every entity below. `[Our design]`

- **Scalar types only:** `String`, `Int`, `Float`, `Boolean`, `DateTime`, `Json`. No
 `@db.*` native type attributes.
- **No native `enum` blocks.** Enums are `String` fields validated by app-level Zod unions.
 Values are chosen to promote losslessly to native Postgres enums later. This resolves
 conflict C3 (Spec 6 was factually wrong that Prisma enums work on SQLite).
- **No scalar list fields** (`Type[]`). Many-to-many is modeled with explicit join tables
 (`TeamMembership`, `UseCaseProperty`, `CalculationGlobalInput`, `MilestoneUseCase`).
- **Money is `Int` minor units** (cents), currency stored per row. No `Decimal`
 dependency. This resolves conflict C1: float ROI drift breaks the deterministic
 golden-path assertion, so integer minor units win. Display rounding happens at the
 serializer, not in storage.
- **Structured columns are `Json`** (AST, event payloads, denormalized summaries). Resolves
 conflict C4. One hard rule: no DB-side JSON operators in app code — all JSON logic runs in
 TypeScript, so `Json` behaves identically on SQLite TEXT and Postgres `jsonb`.
- **IDs are `cuid()`** (conflict C16); deterministic seeds pin fixed IDs.
- **Tenant key is `workspaceId`**, stamped server-side by `TenantRepo`, never taken from
 client input (conflict C5: `Workspace` is the tenant boundary for MVP; Spec 6's
 `organizationId` was renamed throughout).

### The Postgres switch

`datasource db { provider = "sqlite" }` becomes `provider = "postgresql"` with no other
schema change (`docs/postgres-switch.md`). `npm run db:check` asserts the no-`@db.*` /
no-native-enum invariants. `prisma/rls.sql` ships Postgres row-level-security DDL that pins
`workspaceId` per connection as defense-in-depth behind `TenantRepo`; it is a no-op on
SQLite and never run in the demo (blueprint §B.10 lists RLS enforcement as EE).

---

## Entity groups

### Identity / tenancy

- **Workspace** — the tenant boundary. `slug` unique, `defaultCurrency`, `ssoMode`
 (`local|oidc|saml`), `adminGlobalRead`, `retentionPolicyJson`. SSO modes beyond `local`
 are stubs (§B.10).
- **User** — `@@unique([workspaceId, email])`. Carries `orgRole`
 (`owner|admin|manager|member|viewer`), a separate `canEditFramework` capability flag,
 `status`, and auth material (`passwordHash` in a self-describing `scrypt$logN$r$p$salt$hash`
 format, `totpSeedCipher`, `recoveryCodesHash`, `externalId` for directory sync).
- **Team** + **TeamMembership** (join table, composite PK `[teamId, userId]`).
- **Session** — server sessions with `revokedAt`.

### RBAC

- **AclEntry** — object-level ACL, deny-by-default. `(objectType, objectId, principalType,
 principalId, permission)` unique. `principalType ∈ user|team|role`; `permission ∈
 view|comment|edit|share|admin`. This plus the org-role field on `User` is the whole authz
 model; there is one `can()` choke point in the service layer (blueprint A.1.2). `[Our design]`

### CRM / deal

- **Account** — `name`, `industry`, `numberOfEmployees`, `annualRevenueMinor` (minor units),
 `crmExternalId`. `[Observed/Public]` category concept (accounts drive value cases).
- **Opportunity** — belongs to an `Account`; `amountMinor`, `currency`, `closeDate`,
 `stage`, `status` (derived from CRM Is Won/Is Closed), `crmExternalId`. Has an optional
 1:1 `BusinessCase`. `[Observed/Public]`

### Value Framework (templates)

This is the reusable library side of the template→instance spine.

- **ValueFramework** — one per workspace (`workspaceId @unique`), carries a `version` Int.
 `[Observed/Public]` (value frameworks are a documented category concept).
- **UseCaseTemplate** — a reusable use case in the framework. `valueCategory ∈
 cost|revenue|risk`, its own `version` Int, optional `parentUseCaseId` + `isVariant` for
 variant lineage (variants beyond tags are postponed, §B.10). Owns `Calculation` rows via
 `useCaseId`. `[Observed/Public]`
- **PropertyCategory / PropertyValue / UseCaseProperty** — a property taxonomy for tagging
 use cases (join table `UseCaseProperty`). Property-driven AI relevance beyond tags is
 postponed. `[Observed/Public]` concept, `[Our design]` shape.
- **GlobalInput** — workspace-level shared benchmark/assumption values. `valueNumber` or
 `valueMinor`, `isBenchmark`, `sourceUrl`, `sampleSize`, `asOfDate`. **This is the only
 by-reference entity in the snapshot model** (see spine below). `[Observed/Public]`
- **RoiGuardrail** — one per workspace, `minRoi`/`maxRoi` bounds for guardrail evaluation.
- **SupportingContent** — collateral (`kind`, `title`, `url`) optionally tied to a use case.

### Formula representation (Calculation / CalcInput / Subtotal / Total)

The calculation graph is shared by templates and instances — the same four tables hang off
either a `UseCaseTemplate` (via `Calculation.useCaseId`) or a `UseCaseCard` (via
`Calculation.useCaseCardId`); exactly one of the two is set.

- **Calculation** — `mode ∈ projection|tracking` (default `projection`). The `tracking`
 value is the estimate→actual flip (below). Owns `CalcInput`, `Subtotal`, `Total`, and
 `CalculationGlobalInput` join rows.
- **CalcInput** — a leaf input. `refName` is the **stable identifier used in AST refs**;
 `displayName` is for humans. `type ∈ Number|Currency|Percentage|Duration|Text`. Template
 inputs carry only shape (`defaultValue`, `presetsJson`, `highlighted`); instance-only
 fields are null on templates: `category ∈ ReadilyAvailable|Internal|ImprovementMetric`,
 `valueNumber`, `valueMinor` (money inputs), **`valueMode ∈ constant|timeseries`** (default
 `constant`), `locked`, `globalInputId` (by-reference link), `linkedFromSubtotalId`
 (cross-calc DAG edge), `distributionPct`, `source`, `assumption`, and
 `projectionSnapshotJson` (frozen at conversion).
- **Subtotal** and **Total** — derived formula nodes. Each stores `refName` + **`ast`
 (`Json`)** — the formula is stored as a parsed AST, not a string (conflict C2). A parser
 exists only for *authoring* (user types → parse → validate → store AST); it never runs at
 evaluation time. `Subtotal.isPrimary` marks the headline value; `Total.shownOnCard`
 controls card display. `[Our design]` (safe formula engine, never `eval`, A.1.5).

**Formula AST and refName resolution** (`src/server/formula/`): the AST node union
(`ast.ts`) includes `{ kind: "ref"; refName: string }`. `collectRefs` walks the tree to
gather every referenced `refName`. The evaluator (`evaluate.ts`) resolves a ref against a
scope (Map / function / record) — inputs supply leaf values, and derived
subtotal/total refNames are memoized and evaluated in dependency order (`graph.ts` builds
the DAG, with cycle detection). Because refs are **by name**, the AST is portable across a
snapshot copy with no rewriting.

- **CalculationGlobalInput** — join table linking a calc to workspace GlobalInputs.

### Business Case (instances)

The instantiated side of the spine.

- **BusinessCase** — 1:1 optional with `Opportunity` (`opportunityId @unique`). Carries
 `currency`, `contractLengthMonths`, **`frameworkVersionRef` Int** (which framework version
 it was built from), `lifecycle` (`draft|editing|saved|shared|closed_won|
 realization_active|renewal|closed_lost|archived`), and `levelOfDetail` (`LOW|MEDIUM|HIGH`).
 Owns `Scenario[]`, and optional 1:1 `ValueHypothesis`, `DealContext`, `CustomerSurvey`,
 plus `Comment[]`. `[Observed/Public]`
- **Scenario** — `kind ∈ baseline|alternative|realization` (default `baseline`), plus an
 `isRealization` flag and `contractTermsJson`. N scenarios are supported (conflict C8
 relaxed Spec 1's "exactly 2"), with the invariant: exactly one `realization` scenario per
 case. Owns `UseCaseCard[]`, optional 1:1 `Investment`, `Timeline`, `ValueSummary`, and
 `Milestone[]`.
- **UseCaseCard** — the **instance snapshot** of a `UseCaseTemplate` on a scenario. Stores
 `templateUseCaseId` + **`templateVersionRef` Int** (the version snapshotted), plus a full
 copy of `name`, `description`, `valueCategory`, and its own `Calculation` graph. `startMonth`/
 `endMonth`/`order` position it. `[Observed/Public]`
- **ValueHypothesis** — AI-generated narrative (`priorities`, `challenges`, `futureState`,
 `templateKind`, `generatedBy` default `"mock"`). Mock-first (§B.10).
- **DealContext** + **CallTranscript** — deal notes and imported transcripts
 (`provenance` default `"transcript"`, `contextQuality` score).
- **Investment** + **InvestmentFee** — cost side. `feeType ∈ recurring|one_time`,
 `yearValuesJson` holds per-year values.
- **Timeline** + **Phase** + **RampPhase** — schedule and ramp. Schema-present; the golden
 path uses flat benefit rather than ramping (conflict C17).
- **CustomerSurvey** + **SurveyResponse** — customer-submitted input values
 (`inputRefName` ties a response to a `CalcInput` by refName; `status ∈
 pending|accepted|dismissed`).
- **Comment** — threaded (`parentCommentId`), targets any object (`targetKind`/`targetId`),
 `resolved` flag.

### Value Realization (actuals)

- **Measurement** — the actuals time series. `calcInputId` + `month` (`YYYY-MM`) unique;
 `value` Float; `source ∈ manual|csv|warehouse|customer_reported`; optional
 `warehouseMappingId`. Measurements attach to the `ImprovementMetric` timeseries input
 created at conversion. `[Observed/Public]`
- **Milestone** + **MilestoneUseCase** — realization milestones (`scope`, `startMonth`,
 `plannedEndMonth`, `endMonth` as `YYYY-MM` strings) linked to cards via the join table.
- **ValueSummary** — one per scenario (`scenarioId @unique`), the realization roll-up:
 `realizedToDateMinor`, `estimatedToDateMinor` (both minor units), `perUseCaseJson`,
 `overTimeJson`, `computedAt`. Recomputed by `valueSummaryService`. `[Our design]`

### Analytics read model

- **BusinessCaseSummary** — a denormalized per-case read model (`businessCaseId @unique`)
 holding precomputed `annualBenefitMinor`, `annualInvestmentMinor`, `roi`, `paybackMonths`,
 `useCaseCount`, `valueRealizedToDateMinor`, `numberOfVisits`, `externalCollaborators`,
 `stage`/`status`, etc. Rebuilt from the `DomainEvent` outbox. The seeded analytics view is
 real; the NL text-to-SQL agent is stubbed (§B.10). `[Our design]`

### Sharing / external

- **SharedLink** — tokenized external link (`token @unique`, `accessLevel` default
 `present_readonly`, `scope`, `requireEmailVerify` default true, `expiresAt`, `revokedAt`).
- **ExternalCollaborator** — invited external email (`verified`, `role`) on a link.
- **ShareVisit** — visit log with `verifiedEmail`/`verifiedAt` (email-verify is a stub
 gate). `[Open-source extension]` framing; sharing is `[Observed/Public]`.

### OAuth / tokens / idempotency

- **OAuthClient**, **OAuthAuthCode** (PKCE `codeChallenge`/`codeChallengeMethod`),
 **AccessToken** (`kind ∈ oauth|pat`, `tokenHash @unique`), **RefreshToken** (rotation
 family: `familyId`, `rotatedFrom`, `hardExpiresAt`). Machine PATs are the real MVP auth
 path; OAuth2 authorization-code+PKCE endpoints are scaffolded but the demo/tests use PATs
 (conflict C11). `[Our design]`
- **IdempotencyKey** — `(workspaceId, route, key)` unique, caches `responseJson` +
 `statusCode` for safe REST retries.

### Integrations / secrets / sync / export

- **Integration** — a connector instance (`kind`, `connectorId`, `status`, `configJson`,
 `hasSecret`, `cadenceSeconds`). CRM/warehouse connectors are mock/fixture-backed (§B.10).
- **Secret** — envelope-encrypted credential (`ciphertext`, `keyId`, `iv`, `tag`) via
 `LocalSecretCipher`; KMS is a seam only.
- **WarehouseSource** + **WarehouseMetricMapping** — warehouse cursor state and the
 `(scenarioId, calcInputId)`-unique mapping of a warehouse metric to a `CalcInput`.
- **ByomServer** — bring-your-own-model MCP endpoint registration (`protoVersion`,
 `authKind`, `enabled` default false). SSRF guard (`safeFetch`) is real; outbound calls
 are disabled by default (§B.10).
- **MockCrmWriteBack** — captured CRM write-back payloads (mock connector).
- **SyncRun** — sync execution record (`rowsRead`/`rowsApplied`/`rowsRejected`,
 `cursorBefore`/`cursorAfter`, `errorCode`/`errorMessage`).
- **ExportJob** — export request (`format`, `status`, `filePath`, `expiresAt`). JSON/CSV/MD/
 PDF-print/Present are real; PPTX/slides return `{status:"stubbed"}` (conflict C12).

### Webhooks

- **WebhookEndpoint** (`eventTypes`, `secretRef` for HMAC) + **WebhookDelivery**
 (`attempts`, `nextAttempt`, `lastError`, dead-letter after 6 attempts). Fed by the
 `DomainEvent` outbox via the in-process scheduler (conflict C13). `[Open-source extension]`

### Agent

- **AgentSession** + **AgentMessage** — VE agent conversation (`provider`, `model`,
 `retrievalSnapshotRef`, `role`/`content`/`planRef`). Mock-first (§B.10).
- **ProposedChange** — the draft→approve→undo unit: `forwardCommandJson` +
 `inverseCommandJson` (undo), `diffSummaryJson`, `provenanceJson`, `warningsJson`,
 `status ∈ pending|approved|rejected`. Every AI write goes through this. `[Our design]`

### Audit / events

- **AuditEvent** — append-only, hash-chained. `(workspaceId, seq)` unique (per-workspace
 monotonic sequence); `hash = sha256(prevHash + canonical(record-without-hash))`;
 before/after are **references** (`beforeRef`/`afterRef`), not raw values. `surface ∈
 ui|rest|mcp|agent|sync|seed` records which adapter drove the write; `provenanceTags`
 preserves evidence lineage. This is the single canonical audit model (conflict C7 merged
 `AuditLog`+`AuditEvent`). `[Our design]`
- **DomainEvent** — transactional outbox (`dispatched` flag) that drives audit, webhooks,
 and summary rebuild. `[Our design]`

---

## The load-bearing spine

Four mechanics carry the domain. Verified against `src/server/services/`.

### 1. Template → instance snapshot (`_copy.ts`)

`instantiateUseCase` deep-copies a `UseCaseTemplate`'s calculation graph onto a new
`UseCaseCard`, stamping `templateVersionRef` with the template version at copy time.
`copyCalculations` clones every `Calculation` + `CalcInput` + `Subtotal` + `Total`:

- **Subtotal/Total `ast` is cloned byte-identical.** Because AST refs are `refName`-based
 and stable, no AST rewriting is needed on copy.
- **`GlobalInput` links are preserved by reference** — `globalInputId` is copied, not the
 value. This is the *single* by-reference exception to snapshot isolation, so editing a
 workspace benchmark propagates to instances, while every other edit does not.
- **`linkedFromSubtotalId` (a by-id DAG edge) IS remapped** to the newly created subtotal id
 via `subtotalIdMap`.
- Every new row gets a deterministic id from an injected `idGen`.

**Snapshot isolation:** editing a `UseCaseTemplate` or `ValueFramework` never retro-mutates
existing `UseCaseCard`s. The card holds its own copy; `frameworkVersionRef` /
`templateVersionRef` record the point-in-time it was taken from. (blueprint A.1.3/A.1.4)

### 2. Estimate → actual lineage (`calculationService.convertCalculationToTracking`)

`CalcInput.valueMode ∈ constant|timeseries` distinguishes a fixed estimate from a tracked
series. Conversion is **one-way** and rejects a second call (guarded by `Calculation.mode`):

1. Reject if `calc.mode !== "projection"` (`InvariantError`, conversion is one-way).
2. Pick the driver input (explicit refName arg → first `highlighted` → first input).
3. **Freeze the projection snapshot** into `driver.projectionSnapshotJson`
 (`{ projectedValueNumber, projectedValueMinor, valueMode }`), rename it to
 `"… (baseline)"`, and set `locked = true` — the **baseline is immutable**.
4. Create a new `ImprovementMetric` input with `valueMode = "timeseries"`, refName
 `${driver.refName}_actual`, carrying the driver's `type`/`unit` so the measurement write
 path normalizes a Currency actual to minor units (a fix from the code review — without it
 a $5,000 actual stored as `5000` would be 100x off the minor-unit baseline).
5. **Repoint every Subtotal AND Total AST** that references the driver from the baseline
 refName to the actual refName (via `renameRef`), guarded by `collectRefs`. Not just the
 primary subtotal — any derived node that reads the driver must now read the tracked
 actual, or that stream would keep silently reporting the frozen baseline.
6. Flip `Calculation.mode` to `"tracking"`.

Realization itself is a sibling `Scenario` (`kind = realization`, `isRealization = true`),
seeded by cloning the agreed baseline scenario's cards (`realizationService`), then converting
its calcs. `Measurement` rows (keyed `(calcInputId, month)`) supply the actuals;
`ValueSummary` rolls them up into `realizedToDateMinor` vs `estimatedToDateMinor`.
(blueprint A.1.3)

---

## Relationship summary (ERD-ish)

```
Workspace 1─┬─* User ──* TeamMembership *── Team
 ├─* Session
 ├─* AclEntry
 ├─1 ValueFramework 1─* UseCaseTemplate 1─* Calculation(template)
 │ └─* CalcInput / Subtotal / Total
 ├─* GlobalInput ──(by-ref)── CalcInput (only by-reference exception)
 ├─* Account 1─* Opportunity 1─1 BusinessCase
 │ │
 │ ┌─────────────────────────┤
 │ 1 1
 │ ValueHypothesis * Scenario (baseline|alternative|realization)
 │ DealContext 1─* CallTranscript │
 │ CustomerSurvey 1─* SurveyResponse ├─* UseCaseCard 1─* Calculation(instance)
 │ Comment │ (templateVersionRef snapshot)
 │ │ └─* CalcInput 1─* Measurement
 │ ├─1 Investment 1─* InvestmentFee
 │ ├─1 Timeline 1─* Phase / RampPhase
 │ ├─* Milestone ──* MilestoneUseCase ── UseCaseCard
 │ └─1 ValueSummary
 ├─* BusinessCaseSummary (read model, rebuilt from DomainEvent)
 ├─* SharedLink 1─* ExternalCollaborator / ShareVisit
 ├─* OAuthClient / AccessToken / RefreshToken / OAuthAuthCode / IdempotencyKey
 ├─* Integration 1─* Secret ; WarehouseSource ; WarehouseMetricMapping ; ByomServer ; SyncRun ; ExportJob
 ├─* WebhookEndpoint 1─* WebhookDelivery
 ├─* AgentSession 1─* AgentMessage ; ProposedChange
 └─* AuditEvent (hash-chained) ; DomainEvent (outbox)
```

Notes on cardinality worth stating explicitly:

- `Calculation` belongs to **either** a `UseCaseTemplate` (`useCaseId`) **or** a
 `UseCaseCard` (`useCaseCardId`) — never both; the same four child tables serve both sides.
- `BusinessCase.opportunityId`, `Scenario→ValueSummary`, `Scenario→Investment`,
 `Scenario→Timeline`, and the per-case satellites (`ValueHypothesis`, `DealContext`,
 `CustomerSurvey`) are 1:1 (enforced by `@unique`).
- `ValueFramework.workspaceId`, `RoiGuardrail.workspaceId` are `@unique` — one per workspace.

## [Observed] vs [Our design], at a glance

- **`[Observed/Public]` category concepts:** Account/Opportunity CRM link, ValueFramework →
 UseCaseTemplate library, value categories (`cost|revenue|risk`), business case →
 scenarios, use-case cards, GlobalInput benchmarks, Measurement-based realization,
 ValueHypothesis narrative, sharing/present mode.
- **`[Our design]` decisions:** integer minor-unit money, AST-as-Json formula storage,
 `refName` resolution, the `valueMode` + one-way `convertCalculationToTracking` conversion
 with immutable frozen baseline, `AclEntry`+org-role RBAC, hash-chained `AuditEvent`,
 `DomainEvent` outbox, `ProposedChange` draft→approve→undo, PAT-first auth, portability
 constraints.
- **`[Open-source extension]`:** webhook delivery, BYOM inbound MCP, granular default-off
 MCP write scopes (schema-adjacent, enforced in the service layer).
