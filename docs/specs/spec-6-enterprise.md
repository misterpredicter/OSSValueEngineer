# Spec 6 — Enterprise / Data / Governance

**Program:** OpenValue — open-source Value Intelligence platform (clean-room, inspired by public research on the reference platform).
**Owner:** Spec 6 author.
**Status:** Implementation-ready draft.
**Target stack (fixed):** TypeScript (strict); Next.js 15 App Router (single app, UI + REST route handlers); Prisma ORM on SQLite for the runnable demo, schema kept Postgres-compatible; MCP server via `@modelcontextprotocol/sdk` over HTTP in the same app; React 19 + lightweight components; Vitest; deterministic seed. AI/LLM behind a provider abstraction with a no-key MOCK MODE. Background jobs = in-process scheduler abstraction (no Redis).
**Run contract:** `npm install && npm run db:setup && npm run seed && npm run dev`.

**Evidence discipline.** Every product behavior is tagged `[Observed/Public]`, `[Inferred]`, `[Assumption]`, or `[Unknown]` with confidence where the source reports it. Everything we design beyond observed behavior is labeled **[Our design]** or **[Open-source extension]**. No the reference platform proprietary text, UI, or brand is reproduced; short quoted labels are evidence only. Primary source: `docs/product-dossier.md` §11, §12, §15 and the internal research corpus (checklist §12), the internal research corpus/§9, the internal research corpus

**Cross-spec references (by topic, since spec numbering may shift):**
- *Domain-model spec* — core entities (Organization/Workspace, User, BusinessCase, Scenario, Calculation, Input, Measurement). This spec adds `tenant_id`, ACLs, audit, integration, and export tables and constrains how every other spec's tables are scoped.
- *Formula-engine spec* — owns the expression grammar/evaluator. This spec owns the **sandbox security requirements** that engine must satisfy (§ Formula sandbox).
- *AI/agent spec* — owns the agent loop. This spec owns **privilege inheritance, provenance tagging, draft-then-approve non-bypassability, and tool allowlists** as they touch enterprise data.
- *MCP/API spec* — owns tool/endpoint surface. This spec owns **OAuth/scope/tenant-binding and the `can()` enforcement invariant** every tool must call.

---

## 1. Goals

1. **Multi-tenant from row zero.** Workspace scoping enforced in the **service/repository layer** (and a Postgres RLS backstop), never only in the UI. Cross-tenant read/write/list/export/AI-retrieval is structurally impossible, not merely unlikely. **[Our design]** (extends observed single-tenancy floor — dossier §15 `[Observed/Public]` two-tier RBAC).
2. **Real RBAC** that improves on the observed two-tier `admin`/`user` model — a role hierarchy plus **object-level ACLs** and a per-case external tier, all resolved through one central `can(principal, permission, object)` check. **[Our design]** (observed floor: `manage-users.md` `[Observed/Public, 0.9]` — "straightforward role-based access rather than granular object-level permissions").
3. **SSO/SCIM-ready architecture:** interfaces + working **stub adapters** for the offline MVP (dev-credentials, in-memory directory), with real OIDC/SAML/SCIM implementable behind the same interface later. **[Our design]** (floor: `sso.md`, `scim.md`, `password.md` `[Observed/Public, 0.9]`).
4. **CRM integration abstraction:** one `CrmConnector` interface, **mock Salesforce + HubSpot connectors** with realistic fixture data, explicit field mapping, a bidirectional sync model, and a documented **write-back record shape**. **[Our design]** grounded in observed Salesforce/HubSpot behavior (`salesforce.md`, `hubspot.md` `[Observed/Public, 0.9]`).
5. **Warehouse ingestion abstraction:** one `WarehouseConnector` interface, **mock Snowflake + BigQuery adapters** honoring the observed `(account, metric_id, value FLOAT64, timestamp, cursor, period)` row contract, with **sync runs** carrying monitoring/error states. **[Our design]** grounded in `data-platforms/setup.md` `[Observed/Public, 0.9]`. Adds Postgres/DuckDB/CSV sources for self-hosters. **[Open-source extension]**
6. **Data export** as a **better-normalized** artifact than the observed flat 27-column one-row-per-opportunity dump: a documented denormalized business-case export in **CSV and JSON**, plus the flat compatibility row. **[Our design]** (observed: `data-export.md` `[Observed/Public, 0.9]` — "one row per opportunity," warehouse-sync-only, no file/API export).
7. **Audit logs:** append-only, hash-chained per tenant, a documented **event catalog** with `actor / action / object / before / after`, admin-queryable, never containing secrets or raw PII. **[Our design]** (observed floor: MCP "every action logged under your user" `[Observed/Public]`; a general audit log was only `[Inferred, ~0.4]` in the benchmark — an OpenValue differentiator).
8. **Integration secret handling:** encrypted at rest, per-tenant key derivation, **write-only** in the API (never returned to the browser). **[Our design]** matching observed BYOM/warehouse behavior (`bring-your-own-mcp.md`, `data-platforms/setup.md` — "never returned to the browser… stored server-side," "encrypted at rest" `[Observed/Public, 0.9]`).
9. **Data retention** as a configurable, auditable per-tenant policy plus data-subject export/erasure. **[Our design]** (observed: "Data Management is an enterprise feature available on demand," specifics undocumented `[Observed/Public(gap), 0.6]`).
10. **Formula sandbox requirements** the formula engine must meet: no host-language execution of user/AI formula text; restricted AST; resource limits; same-tenant reference integrity; determinism. **[Our design]** (observed syntax `[Unknown]`; design is precautionary).
11. **SSRF protection** on every user-influenced outbound fetch (BYOM URLs, integration instance URLs, AI web-research). **[Our design]** matching observed BYOM SSRF control `[Observed/Public, 0.9]`.
12. **Everything runs fully offline** in mock mode with the fixed run contract; real providers activate only when credentials/keys are present.

---

## 2. Non-goals

1. **No real OIDC/SAML/SCIM protocol implementation in the MVP.** We ship the interfaces + stub adapters and a design note for the real ones. Wiring `openid-client`/`@node-saml` is post-MVP EE work. **[Our design]** — deliberately scoped.
2. **No real network egress in mock mode.** Mock CRM/warehouse connectors read fixtures; no live Salesforce/Snowflake calls. Real adapters are interface-compatible stubs marked `NotImplemented` until EE.
3. **No proprietary benchmark data pool.** Cross-tenant anonymized benchmarks are explicitly out (dossier §18 moat #1 — "OSS is structurally weak here").
4. **No KMS/HSM dependency for the demo.** Envelope encryption uses a local master key from env; the interface accepts a KMS-backed provider later. **[Our design]**
5. **No billing/subscription system.** `owner` role reserves billing grants but billing UI/logic is out.
6. **No CPQ / e-signature / approval-chain workflow** (dossier §6 lists these as Absent in the benchmark; out of scope here).
7. **This spec does not define the formula grammar or the agent prompt** — only the security constraints on them.

---

## 3. User stories (numbered, per persona)

Personas per dossier §4. `[Observed/Public]` persona role unless tagged.

**RevOps / Workspace Admin (internal `admin`)**
1. As an admin, I invite a user and assign a role (`admin|manager|member|viewer`) so access matches their job. **[Our design]**
2. As an admin, I connect a CRM (mock Salesforce/HubSpot) by entering credentials once; the credential is stored write-only and I can rotate or disconnect it, and I never see the secret again. **[Our design]** (floor `[Observed/Public]`).
3. As an admin, I configure a warehouse source and see each **sync run** with status (`success|partial|error`), row counts, and error detail so I can trust realized-value numbers. **[Our design]**
4. As an admin, I open the **audit log**, filter by actor/action/object/date, and export it for a security review. **[Our design]**
5. As an admin, I set a **retention policy** (e.g. delete resolved transcripts after N days) and trigger a **data-subject export/erasure** on request. **[Our design]**
6. As an admin, I enable/disable `org.admin_global_read`, and the toggle itself is audited. **[Our design]**

**Owner (internal `owner`)**
7. As an owner, I rotate the tenant's secrets and (eventually) delete the tenant; only I can. **[Our design]**

**Manager (internal `manager`)**
8. As a manager, I read and reassign ownership of any business case within my team(s) but not other teams'. **[Our design]** (observed teams are tags, not boundaries — `manage-users.md` `[Observed/Public]`; making them a boundary is our extension).

**Member / Seller (internal `member`)**
9. As a member, I create a business case and it is private to me + my team by default; nobody outside sees it unless I share it. **[Our design]** (deny-by-default; observed = ownership + explicit share `[Observed/Public]`).
10. As a member, I export my business case as **CSV or JSON** to hand to finance, and the export excludes fields I'm not allowed to see. **[Our design]** (observed export is warehouse-only flat rows — we add file export).
11. As a member, I map a warehouse metric onto a realization input so monthly actuals auto-fill. **[Observed/Public]** mechanism, our sync model.

**Viewer (internal `viewer`)**
12. As a viewer, I can read a case shared to me but the raw API response omits sensitivity-tagged financial fields — they are redacted server-side, not hidden by CSS. **[Our design]**

**External Editor / Commenter (per-case `guest`)**
13. As an external champion, I open a single business case via an unguessable, expiring, revocable link, edit inputs / leave comments (per link scope), and I never see internal ROI-guardrail warnings or other deals. **[Observed/Public]** mechanism (accountless email-verified Editor/Commenter — `sharing-and-collaboration.md`), our hardening (expiry/revocation/redaction).

**Developer / Agent (via MCP)**
14. As an agent acting for a member, every tool call runs the same `can()` check as the UI and can never touch data the member can't; high-impact tools (invite, export, connect integration, add BYOM) are excluded from autonomous reach. **[Our design]** (privilege inheritance; observed floor: MCP "access limited to data the user can view" `[Observed/Public]`).

**Security reviewer**
15. As a reviewer, I run the automated cross-tenant probe suite and the injection/SSRF/formula-sandbox tests and get pass/fail per checklist item (agent-g §12). **[Our design]**

---

## 4. System requirements

### 4.1 Multi-tenant architecture (workspace scoping EVERYWHERE)

**Model.** `Organization` is the tenant boundary. (Observed docs conflate Organization/Workspace — dossier §12 `[Inferred]`; we make `Organization` = tenant and allow multiple `Workspace`s inside it later. For MVP, one Workspace per Org; `tenant_id` = `organizationId`.) **[Our design]**

**Invariants (testable — maps to agent-g checklist 2,3,7,8,9,11):**
1. **Every tenant-scoped row carries a non-null, immutable `organizationId`.** Set server-side from the session at create; never accepted from the client; never updatable. A CI/migration check asserts presence on all tenant tables. *(checklist 7)*
2. **All data access goes through a tenant-scoped repository.** A single `TenantRepo` (built from the request's `AuthContext`) injects `where: { organizationId }` on every read, and stamps `organizationId` on every write. Raw `prisma.*` calls in route handlers/services are banned by an ESLint rule (`no-restricted-imports` on the raw client outside `lib/db/`) + a grep CI check. *(checklist 8)*
3. **Postgres RLS backstop (documented, off on SQLite).** On Postgres, every tenant table gets `ENABLE ROW LEVEL SECURITY` + a policy `USING (organization_id = current_setting('app.current_org')::uuid)`, and the request sets `app.current_org` per transaction. SQLite has no RLS, so the repository layer is the sole enforcement locally; **the RLS DDL ships as a `prisma/rls.sql` applied only when `DATABASE_PROVIDER=postgresql`.** Documented in `docs/postgres-switch.md`. **[Our design]**
4. **No global ID trust.** `GET /cases/:id` loads the row, checks `row.organizationId === ctx.organizationId` **before** the ACL check; a cross-tenant ID returns **404** (no 403 existence oracle). *(checklist 3)*
5. **Namespaced side channels.** In-process job queue entries, cache keys, and blob/file paths are prefixed `{organizationId}:`; every scheduled job carries and re-asserts `organizationId` before doing work. *(checklist 11)*
6. **Per-tenant encryption context** for secrets/exports (§4.8). *(supports checklist 35)*
7. **AI retrieval partitions by tenant.** If/when a vector store is added, retrieval filters by `organizationId`; MVP mock retrieval reads only the tenant's rows. *(checklist 10)*
8. **Automated cross-tenant probe suite** exists for every resource type (read/write/list/export/AI). *(checklist 9)*

`AuthContext` (constructed once per request in middleware, passed explicitly — never read from globals):
```ts
interface AuthContext {
 organizationId: string; // tenant; immutable for the request
 principal: Principal; // { type: 'user'|'service'|'agent', id, onBehalfOf? }
 orgRole: OrgRole; // owner|admin|manager|member|viewer|guest
 teamIds: string[]; // for manager/team scoping
 scopes: Scope[]; // OAuth/MCP scopes when via API
 via: 'ui'|'rest'|'mcp';
}
```

### 4.2 RBAC (improve on the two-tier benchmark)

Two layers, resolved by **one** function `can(ctx, permission, object) → boolean`. **[Our design]** (observed floor: two roles only, no object-level perms — `manage-users.md` `[Observed/Public, 0.9]`).

**Layer 1 — Org roles** (coarse; SCIM-group-mappable):

| Role | Intent | Key grants |
|---|---|---|
| `owner` | billing + tenant lifecycle | all `admin` grants + delete-tenant, rotate tenant secrets, manage billing |
| `admin` | security/config | manage users/roles/integrations/SSO/SCIM, read audit log, publish framework, set retention |
| `manager` | team lead | read all cases in assigned team(s), reassign ownership, approve agent actions on team cases |
| `member` | IC seller | create/own cases, use AI, share, export own cases |
| `viewer` | internal read-only | read cases shared to them; no AI, no export; sensitivity-tagged fields redacted |
| `guest` | external buyer/champion | scoped read/comment/edit of a **single** shared case via capability link; never sees internal warnings/guardrails |

**Layer 2 — Object-level ACLs** (the benchmark gap). Every first-class object (`BusinessCase`, `ValueFramework`, `Scenario`, `Integration`, `ExportJob`, `WarehouseSource`) can carry ACL rows:
```
AclEntry { organizationId, objectType, objectId, principalType: 'user'|'team'|'role',
 principalId, permission: 'view'|'comment'|'edit'|'share'|'admin' }
```
Rules:
- **Deny-by-default.** No matching grant ⇒ no access. *(checklist 5)*
- Creator gets `admin` on the object; their team gets `view` by default (configurable per team). *(checklist 5)*
- Sharing grants are **additive and explicit**. Admins do **not** implicitly read every object unless `org.admin_global_read` is enabled — and enabling it is audited. *(checklist)*
- **Per-case external tier** (`guest`) is expressed as a `SharedLink` (capability), not an AclEntry, and is limited to `view|comment|edit` on exactly one case with **no** visibility of guardrail/margin fields.
- **Field-level sensitivity:** fields tagged `sensitivity: 'financial'|'pii'` are redacted server-side for `viewer`/`guest` in every serializer (§4.7). *(checklist 6)*

**Permission derivation** (`can`): resolves org-role base grants, then object ACL grants (union across user + team + role principals), then applies field redaction at the serializer boundary. Permission ordering: `admin > share > edit > comment > view`. A higher permission implies all lower ones.

**Enforcement invariants (testable — checklist 1,2,4,6,21,27):**
- Authorization is enforced **server-side on every state-changing endpoint and every read serializer**; a grep/CI check asserts no mutating route lacks a `can()` call. *(checklist 1)*
- Decisions derive from `AuthContext` (server session/token), **never** from client-supplied `role`, `organizationId`, `ownerId`, or `isAdmin`. *(checklist 2)*
- Agent/MCP tools call the **same** `can()`; the MCP surface is not a privilege backdoor. *(checklist 21)*
- Guest links: ≥128-bit random token, single-object, expiring, revocable, `view|comment|edit` only. *(checklist 4)*

### 4.3 SSO / SCIM-ready architecture (interfaces + stub adapters)

Real protocols are post-MVP; we ship the seams. **[Our design]** (floor `[Observed/Public, 0.9]`: OIDC+SAML SP-initiated, TOTP MFA mandatory for password login, SCIM 2.0 with suspend-on-delete + hashed tenant-scoped bearer token).

**Interfaces:**
```ts
interface IdentityProvider { // authentication
 kind: 'local' | 'oidc' | 'saml';
 beginLogin(orgId: string): Promise<{ redirectUrl?: string; challenge?: string }>;
 completeLogin(params: Record<string,string>): Promise<AuthenticatedUser>;
 // validates: OIDC iss/aud/exp/nonce + PKCE+state; SAML sig/Issuer/Audience/Recipient/timebounds + replay cache
}
interface DirectoryProvider { // SCIM provisioning
 upsertUser(scimUser: ScimUser): Promise<User>;
 deprovision(externalId: string): Promise<void>; // suspend: revoke ALL sessions/refresh/MCP/integration tokens
 mapGroupsToRoles(groups: string[]): { orgRole: OrgRole; teamIds: string[] };
}
```

**MVP stub adapters (offline):**
- `LocalIdentityProvider` — email + password (argon2/scrypt-hashed) + **TOTP MFA** (real `otplib`, seed encrypted at rest, recovery codes hashed). Enforced for all non-SSO login. *(checklist 15)*
- `StubOidcProvider` / `StubSamlProvider` — accept a signed **dev assertion** from a local fixture issuer, exercising the full validation path (nonce/state/replay-cache) against fixtures so the security logic is real even though the network IdP is mocked. Marked `provider: 'stub'` in the DB. Design note `docs/sso-real.md` lists the drop-in libraries (`openid-client`, `@node-saml/node-saml`).
- `StubScimDirectory` — a REST route group `/scim/v2/Users` guarded by a **hashed, tenant-scoped bearer token** (SHA-256, shown once, rotatable); DELETE = **suspend** (revoke all tokens/sessions, preserve data) with hard-delete a separate admin action; **JIT provisioning defaults to `member`/`viewer`, never `admin`.** *(checklist 16,17,18)*

**Design invariants for the real implementation (documented, tested against stubs):**
- **Domain-verified SSO enforcement:** once a tenant enforces SSO for a verified domain, block password/magic-link fallback for those users. *(checklist 14)*
- Deprovision **immediately** revokes sessions + refresh + MCP/OAuth + integration tokens (extend the benchmark's refresh-only revocation). *(checklist 16)*

### 4.4 CRM integration abstraction

**One interface, mock connectors.** **[Our design]** grounded in observed bidirectional Salesforce/HubSpot behavior.

```ts
interface CrmConnector {
 id: 'salesforce' | 'hubspot';
 testConnection(secret: DecryptedSecret): Promise<ConnectionStatus>;
 // inbound: pull CRM opportunities/accounts into OpenValue
 pullOpportunities(cursor?: string): Promise<{ records: ExternalOpportunity[]; nextCursor?: string }>;
 pullAccounts(cursor?: string): Promise<{ records: ExternalAccount[]; nextCursor?: string }>;
 // outbound: write the business-case summary back onto the CRM record
 writeBack(record: BusinessCaseWriteBack): Promise<{ externalRecordId: string }>;
 fieldMap: FieldMap; // declarative, inspectable
}
```

**Mock connectors** read fixtures from `fixtures/crm/{salesforce,hubspot}.json` (seeded, realistic: named accounts, opportunities with stage/amount/close date/owner email). `pull*` paginates the fixture with a cursor; `writeBack` appends to an in-memory/SQLite `MockCrmWriteBack` table so tests can assert the exact shape. No network. Real `SalesforceConnector`/`HubspotConnector` implement the same interface (OAuth, `jsforce`/HubSpot SDK) and are `NotImplemented` stubs in MVP.

**Field mapping** (declarative `FieldMap`, editable in admin UI later):

| OpenValue | Salesforce (observed) | HubSpot (observed) | direction |
|---|---|---|---|
| Account.name | Account.Name | Company.name | in |
| Account.externalId | Account.Id | Company.id | in |
| Opportunity.name | Opportunity.Name | Deal.dealname | in |
| Opportunity.stage | Opportunity.StageName | Deal.dealstage | in |
| Opportunity.amount | Opportunity.Amount | Deal.amount | in |
| Opportunity.closeDate | Opportunity.CloseDate | Deal.closedate | in |
| Opportunity.ownerEmail | User.Email (via OwnerId) | Owner (by email) | in |
| BusinessCase → write-back | `OpenValue_Business_Case__c` | custom deal properties | out |

Observed source rows: `salesforce.md`, `hubspot.md` `[Observed/Public, 0.9]`. HubSpot deals without a company association are **skipped** (observed); CRM stays source of truth for core deal fields (observed).

**Bidirectional sync model.** Inbound pull runs on the scheduler (Salesforce cadence observed ~15 min, HubSpot ~5 min — we make cadence a per-source config, default 15 min). Outbound write-back fires on business-case `save`/`close` events. Each run creates a `SyncRun` (§4.5) with status. Conflict rule: **CRM is authoritative for opportunity/account fields; OpenValue is authoritative only for the write-back record.** (Matches observed "HubSpot remains source of truth.") **[Observed/Public]** + **[Our design]** cadence config.

**Write-back record shape** (our normalized superset of the observed Salesforce `*_Business_Case__c` fields + HubSpot deal properties — observed fields: Annual Benefit, Annual Investment, ROI multiple, external-collaborator count, Level-of-Detail, visit count, URL):
```ts
interface BusinessCaseWriteBack {
 externalOpportunityId: string;
 businessCaseId: string;
 name: string;
 annualBenefit: number; // currency, minor units
 annualInvestment: number;
 roiMultiple: number; // 1dp
 paybackMonths: number | null;
 levelOfDetail: 'LOW'|'MEDIUM'|'HIGH';
 externalCollaboratorCount: number;
 visitCount: number;
 valueRealizedToDate: number | null; // post-close
 status: string; // derived from linked opportunity stage (dossier §12 [Inferred])
 url: string; // deep link to the case
 currency: string; // ISO 4217
}
```

### 4.5 Warehouse ingestion abstraction

**One interface, mock Snowflake/BigQuery adapters, plus self-hoster sources.** **[Our design]** grounded in `data-platforms/setup.md` `[Observed/Public, 0.9]`.

```ts
interface WarehouseConnector {
 id: 'snowflake' | 'bigquery' | 'postgres' | 'duckdb' | 'csv';
 testConnection(secret: DecryptedSecret): Promise<ConnectionStatus>;
 // reads the customer's source view honoring the row contract; cursor is the monotonic column
 readMetrics(cursor: string | null): Promise<{ rows: WarehouseMetricRow[]; nextCursor: string }>;
}
```

**Observed row contract** (the source view the customer exposes; one row per `(account, metric, period)`):
```ts
interface WarehouseMetricRow {
 account: string; // STRING — stable account id aligned to an OpenValue account
 metricId: string; // STRING — stable per-metric routing key
 value: number; // FLOAT64 required (NUMERIC rejected — observed)
 measuredAt: string; // TIMESTAMP — when the measurement applies
 cursor: string; // TIMESTAMP — strictly monotonic per (account, metric)
 period: string; // STRING 'YYYY-MM' — monthly alignment label
}
```
Source: `data-platforms/setup.md`, ME09 `[Observed/Public, 0.9]` — FLOAT64 required, NUMERIC rejected; hourly/daily sync; credentials encrypted at rest.

**Mock adapters** read `fixtures/warehouse/{snowflake,bigquery}.csv` shaped exactly as the row contract; `readMetrics(cursor)` returns rows with `cursor > input` and advances. Postgres/DuckDB/CSV adapters are the **[Open-source extension]** so a self-hoster isn't forced onto a cloud warehouse (dossier §11). A shipped **`docs/warehouse-view-contract.md` + example dbt model** documents the `(account, metric, period, value)` view. **[Open-source extension]**

**Sync runs with monitoring / error states.** Every ingestion (and CRM sync) creates:
```ts
SyncRun {
 id, organizationId, connectorId, kind: 'crm_pull'|'crm_writeback'|'warehouse_ingest',
 startedAt, finishedAt?, status: 'running'|'success'|'partial'|'error',
 rowsRead, rowsApplied, rowsRejected, cursorBefore?, cursorAfter?,
 errorCode?, errorMessage? // never contains secrets
}
```
Ingested rows are mapped onto realization inputs via `WarehouseMetricMapping (scenarioId, inputId, metricId)` and written as `Measurement`s with `source='warehouse'` (carry-forward semantics owned by the realization spec). Rejected rows (wrong type, unmapped metric, non-monotonic cursor) increment `rowsRejected` with per-row reasons surfaced in the run detail. Admin UI shows the run history so realized-value numbers are trustworthy (story 3).

### 4.6 Data export (better-normalized than the observed 27-column flat dump)

Observed export = warehouse sync only, **one flat row per opportunity, ~27 columns**, no file/API export (`data-export.md`, ME10 `[Observed/Public, 0.9]`). **OpenValue improves on this** with a real file/API export that is **normalized** and offers both shapes. **[Our design]**

**Export formats:**
1. **Normalized JSON** (default) — a business case as a nested document: `{ businessCase, scenarios[ { inputs[], useCaseCards[], investments[], timeline{} } ], realization{ measurements[], milestones[] }, meta }`. Fully typed, round-trippable.
2. **Normalized CSV bundle** — a zip of relational CSVs (`business_cases.csv`, `scenarios.csv`, `inputs.csv`, `measurements.csv`, `milestones.csv`) joined by ids — better than one denormalized mega-row.
3. **Flat compatibility row** — a single denormalized row per business case matching the observed ~27-column superset, for teams that want the familiar shape / a warehouse `SELECT *`.

**Flat row columns** (our documented superset of the observed set; observed columns from D§4 `[Observed/Public]`):
`id, name, status, stage, account_name, owner_email, currency, annual_benefit, annual_investment, roi_multiple, payback_months, contract_length_months, use_case_count, opportunity_external_id, level_of_detail, visit_count, external_collaborator_count, usage_score, scenario_mode, value_realized_to_date, projected_annual_benefit, realized_vs_projected_pct, flags, created_at, updated_at, closed_at, url` (27).

**Export is permission-aware:** the serializer runs the same field-redaction as reads — a `member` exporting a case they can only `view` gets sensitivity-tagged fields omitted (story 10, checklist 6). Export requests are audited (`export.requested`/`export.completed`) with row/record counts. Export runs as a scheduler job producing a file under the tenant-namespaced blob path; download is a signed, expiring, `can(ctx,'view',export)`-checked route. Warehouse **push** export (to the mock warehouse) reuses the same normalized/flat serializers. **[Our design]**

### 4.7 Audit logs

Append-only, **hash-chained per tenant**, no update/delete API, admin-queryable/exportable, retention configurable (default ≥ 1 year). **[Our design]** (checklist 42,43).

**Event catalog** (`action` values, grouped):

| Category | Actions |
|---|---|
| auth | `auth.login.success`, `auth.login.fail`, `auth.mfa.challenge`, `auth.mfa.fail`, `auth.sso.assert.accepted`, `auth.sso.assert.rejected`, `auth.logout`, `auth.session.revoked`, `auth.password.reset`, `auth.mfa.reset` |
| provisioning | `scim.user.created`, `scim.user.updated`, `scim.user.suspended`, `scim.user.deleted`, `role.changed`, `groupmap.changed`, `invite.sent`, `invite.accepted` |
| authz | `acl.grant`, `acl.revoke`, `share.created`, `share.revoked`, `guestlink.created`, `guestlink.accessed`, `guestlink.expired`, `org.admin_global_read.toggled` |
| business_data | `case.created`, `case.updated`, `case.deleted`, `framework.published`, `scenario.updated`, `formula.created`, `formula.updated` |
| ai_agent | `agent.action.proposed`, `agent.action.approved`, `agent.action.rejected`, `agent.action.reverted`, `agent.tool.invoked` (with model, prompt hash, provenance refs) |
| mcp_oauth | `oauth.authorized`, `oauth.scopes.consented`, `oauth.token.issued`, `oauth.token.refreshed`, `oauth.token.rotated`, `oauth.token.revoked`, `oauth.refresh.reuse_detected` |
| integrations | `integration.connected`, `integration.disconnected`, `secret.set`, `secret.rotated`, `byom.added`, `byom.edited`, `byom.removed`, `ssrf.blocked` |
| export_data | `export.requested`, `export.completed`, `export.downloaded`, `data.bulk_read`, `data.retention.applied`, `data.subject.erased`, `data.subject.exported` |

**Record shape** (`AuditEvent`): `id (uuid)`, `timestamp (UTC ms)`, `organizationId`, `actorId`, `actorType (user|service|agent)`, `onBehalfOf?`, `sourceIp`, `clientId/userAgent`, `action`, `objectType`, `objectId`, `outcome (success|denied|error)`, `reasonCode?`, `beforeRef?`, `afterRef?` (**diff references, not raw values — never secrets/PII**), `requestId`, `provenanceTags?` (AI events), `prevHash`, `hash` (`sha256(prevHash + canonical(record-without-hash))`). A `verifyChain(orgId)` utility recomputes the chain for tamper detection. **Never log** secrets, tokens, raw PII, or full transcript bodies — reference by hash/id (checklist 43).

### 4.8 Integration secret handling

**[Our design]** matching observed "never returned to the browser, stored server-side," "encrypted at rest" `[Observed/Public, 0.9]`. Checklist 34–37.

- **Write-only API.** Secrets are `set`/`rotate` only; **no read-back path.** `GET /integrations/:id` returns metadata + a boolean `hasSecret` + last-4 hint at most, never key material (checklist 34).
- **Envelope encryption, per-tenant key derivation.** `SecretCipher` interface: `encrypt(orgId, plaintext) → { ciphertext, keyId, iv, tag }`, `decrypt(...)`. MVP `LocalSecretCipher` derives a per-tenant DEK via HKDF from an env master key (`OPENVALUE_MASTER_KEY`) + `organizationId` salt, AES-256-GCM. The interface accepts a `KmsSecretCipher` later (checklist 35). Stored in a `Secret` table holding only ciphertext (checklist 35 — DB dump shows ciphertext).
- **Redaction everywhere.** Secrets excluded from logs, audit diffs, error messages, agent prompts, tool descriptions — a `redactSecrets()` pass on all log/error sinks; connector errors surface `errorCode` not raw responses (checklist 36).
- **Rotation + revocation.** Rotate without downtime; disconnect revokes stored tokens; SCIM-suspend/deprovision revokes user-scoped integration tokens (checklist 37).
- **Scoping.** Prefer per-user OAuth for user-visible data; org-level shared keys (e.g. BYOM API key) are **admin-only** and flagged workspace-wide blast radius.

### 4.9 Data retention & privacy

**[Our design]** (observed retention specifics `[Unknown]`). Checklist 44.

- **Per-tenant `RetentionPolicy`**: configurable TTLs by object class (`transcripts`, `auditEvents` (floor ≥ policy min), `syncRuns`, `resolvedComments`, `exportFiles`). A scheduler job enforces TTLs and writes `data.retention.applied` audit events.
- **Data-subject export & erasure**: `exportSubject(email)` collects all rows referencing a person; `eraseSubject(email)` deletes/anonymizes PII (names, emails, transcript bodies) while preserving aggregate financials, and is **not** defeated by SCIM-suspend (suspend preserves data; genuine erasure is a separate, audited action) — checklist 44.
- **AI data flow**: prompts may contain financials/PII, so the provider abstraction carries a `noTraining: true` contract flag and supports a self-hosted/regional model target; a **subprocessor list + DPA + trust page** ship as docs (`docs/trust/`), the differentiator the benchmark lacks (checklist 45,46).

### 4.10 Formula sandbox requirements (constraints the formula engine must satisfy)

**[Our design]** — precautionary (observed syntax `[Unknown]`). The formula-engine spec builds the evaluator; **this spec is the security gate.** Checklist 29–33.

1. **No host-language execution** of user or AI formula text anywhere: no `eval`, `Function`, `exec`, `vm`-with-host-context, or template-string interpolation. A CI grep asserts **zero** hits (checklist 29).
2. **Parse to a restricted AST**: numeric literals, declared input references, `+ - * / %`, parentheses, comparisons, and a fixed allowlist of pure functions (`min,max,round,abs,sum,avg,if,clamp,pow`). Unknown identifiers rejected; no property access, no function definition, no unbounded loops (checklist 30).
3. **Tree-walking evaluator you control**, no host globals/filesystem/network/process access.
4. **Resource limits**: max AST node count + depth, max ops per eval, wall-clock timeout; reject on exceed; guard divide-by-zero, `NaN`/`Infinity`, overflow (checklist 31 — `pow`-bomb/deep nesting rejected, no hang).
5. **Reference integrity**: a formula may reference only inputs in its own business case/framework **and same tenant** (checklist 32 — cross-object/tenant reference rejected).
6. **Determinism**: no clock/random/IO — pure, reproducible, auditable.
7. **AI-authored formulas run the identical path** and appear in an approval card before persisting (checklist 33).

### 4.11 SSRF protections (BYOM + integration URLs + AI web-research)

**[Our design]** matching observed BYOM SSRF control `[Observed/Public, 0.9]`. Checklist 38–41. A single `safeFetch(url, opts, ctx)` gates **every** user-influenced outbound request:

1. **Scheme allowlist**: `https://` only; reject `http/file/gopher/ftp/data/…` (checklist 38).
2. **DNS-resolution-time IP filtering**: resolve host, block private/reserved/link-local/loopback/metadata ranges (RFC1918, `127/8`, `169.254/16`, `::1`, `fc00::/7`, `100.64/10`, cloud metadata IPs); re-check after every redirect (checklist 39).
3. **DNS-rebinding defense**: resolve-then-connect to the **pinned IP**; don't re-resolve between check and connect (checklist 39).
4. **Redirect control**: cap hops, re-validate scheme + IP each hop, never follow to a private IP (checklist 40).
5. **No internal creds leaked**: outbound carries only intended auth, never internal service tokens/metadata creds.
6. **Egress isolation** (documented deployment guidance): fetchers run with no route to internal services/metadata (egress allowlist) as defense-in-depth (checklist 41).
7. **Response limits**: cap size + timeout; fetched content is tagged **untrusted** and flows into the agent-spec provenance system (checklist 40).
8. **BYOM specifics**: admin-only; require HTTPS + public reachability + declared MCP proto version; validate TLS cert; per-tenant scoping; audit every add/edit/remove with acting user (checklist 41).

---

## 5. Data model implications (Prisma; SQLite-runnable, Postgres-compatible)

All new tables are tenant-scoped with `organizationId`. **Portability rules:** no SQLite-only features; UUID strings (not `@db.Uuid`); `DateTime` for timestamps; JSON stored as `String` columns with app-level `JSON.parse` (SQLite lacks a native JSON type — keeps schema Postgres-portable, documented in `docs/postgres-switch.md`); enums as Prisma `enum` (portable). Monetary values as integer minor units. **[Our design]**

```prisma
// ---- Identity / tenancy ----
model Organization { id String @id @default(uuid()) name String createdAt DateTime @default(now())
 ssoMode String @default("local") retentionPolicyJson String? adminGlobalRead Boolean @default(false) }
model User { id String @id @default(uuid()) organizationId String email String orgRole String
 status String @default("active") totpSeedCipher String? recoveryCodesHash String? externalId String?
 @@unique([organizationId, email]) @@index([organizationId]) }
model Team { id String @id @default(uuid()) organizationId String name String @@index([organizationId]) }
model TeamMember { id String @id @default(uuid()) organizationId String teamId String userId String
 @@unique([teamId, userId]) }

// ---- RBAC ----
model AclEntry { id String @id @default(uuid()) organizationId String objectType String objectId String
 principalType String principalId String permission String
 @@unique([objectType, objectId, principalType, principalId, permission]) @@index([organizationId, objectType, objectId]) }
model SharedLink { id String @id @default(uuid()) organizationId String businessCaseId String
 token String @unique scope String expiresAt DateTime? revokedAt DateTime? email String? verified Boolean @default(false) }

// ---- SSO / SCIM ----
model IdentityConnection { id String @id @default(uuid()) organizationId String kind String provider String
 configJson String enforced Boolean @default(false) verifiedDomain String? }
model ScimToken { id String @id @default(uuid()) organizationId String tokenHash String createdAt DateTime @default(now()) revokedAt DateTime? }
model Session { id String @id @default(uuid()) organizationId String userId String createdAt DateTime @default(now()) revokedAt DateTime? }

// ---- Integrations & secrets ----
model Integration { id String @id @default(uuid()) organizationId String kind String connectorId String
 status String @default("disconnected") configJson String hasSecret Boolean @default(false) cadenceSeconds Int @default(900) @@index([organizationId]) }
model Secret { id String @id @default(uuid()) organizationId String integrationId String
 ciphertext String keyId String iv String tag String createdAt DateTime @default(now()) } // ciphertext only
model WarehouseSource { id String @id @default(uuid()) organizationId String connectorId String cursor String? @@index([organizationId]) }
model WarehouseMetricMapping { id String @id @default(uuid()) organizationId String scenarioId String inputId String metricId String
 @@unique([scenarioId, inputId]) }
model ByomServer { id String @id @default(uuid()) organizationId String url String protoVersion String authKind String secretId String? createdBy String }
model MockCrmWriteBack { id String @id @default(uuid()) organizationId String externalOpportunityId String payloadJson String createdAt DateTime @default(now()) } // test-observable

// ---- Sync & export ----
model SyncRun { id String @id @default(uuid()) organizationId String connectorId String kind String
 startedAt DateTime @default(now()) finishedAt DateTime? status String rowsRead Int @default(0)
 rowsApplied Int @default(0) rowsRejected Int @default(0) cursorBefore String? cursorAfter String?
 errorCode String? errorMessage String? @@index([organizationId, connectorId]) }
model ExportJob { id String @id @default(uuid()) organizationId String businessCaseId String? format String
 status String requestedBy String filePath String? rowCount Int @default(0) createdAt DateTime @default(now()) expiresAt DateTime? }

// ---- Audit & retention ----
model AuditEvent { id String @id @default(uuid()) organizationId String timestamp DateTime @default(now())
 actorId String actorType String onBehalfOf String? sourceIp String? clientId String? action String
 objectType String? objectId String? outcome String reasonCode String? beforeRef String? afterRef String?
 requestId String? provenanceTags String? prevHash String hash String @@index([organizationId, timestamp]) @@index([organizationId, action]) }
```
Every table above already exists conceptually as `[Inferred]`/`[H]` in the benchmark data model (dossier §12: Integration Connection, Data Source, Warehouse Metric Mapping, Data Export Job, MCP/BYOM, Audit Log `[Inferred]`) — we make them first-class and tenant-scoped. **[Our design]**

**Migration/CI checks:** (a) every model except `Organization` has `organizationId`; (b) all monetary fields are `Int`; (c) no `@db.*` provider-specific attributes; (d) RLS DDL generated for Postgres.

---

## 6. API implications (Next.js route handlers; MCP mirrors these)

All routes construct `AuthContext` in middleware, call `can()`, and go through `TenantRepo`. Errors use RFC 9457 problem+json; mutations accept `Idempotency-Key`. **[Our design]** (aligns with MCP/API spec).

| Method + path | Purpose | Guard |
|---|---|---|
| `POST /api/auth/login` | local login → MFA → session | rate-limited; MFA required |
| `GET/POST /api/scim/v2/Users` | SCIM provisioning | hashed tenant bearer token |
| `POST /api/users/:id/role` | change role | `admin`; audited |
| `POST /api/acl` / `DELETE /api/acl/:id` | grant/revoke object perm | `can(edit-share, object)`; audited |
| `POST /api/cases/:id/share` | create guest link | `can(share, case)`; token ≥128-bit |
| `GET /api/cases/:id` | read case (redacted per role) | tenant check → `can(view)` |
| `POST /api/integrations` | connect CRM/warehouse (secret write-only) | `admin`; `secret.set` audited |
| `POST /api/integrations/:id/rotate` | rotate secret | `admin`; write-only |
| `GET /api/integrations/:id` | metadata only, **no secret** | `admin` |
| `POST /api/integrations/:id/sync` | trigger sync run | `admin` |
| `GET /api/sync-runs` | run history + errors | `admin` |
| `POST /api/byom` | add BYOM server | `admin`; SSRF-validated; audited |
| `POST /api/cases/:id/export?format=json|csv|flat` | export (permission-aware) | `can(view)`; audited |
| `GET /api/exports/:id/download` | signed, expiring download | `can(view, export)` |
| `GET /api/audit` | query audit log | `admin`; read-only |
| `POST /api/retention` | set retention policy | `admin`; audited |
| `POST /api/privacy/erase` / `/export` | data-subject erasure/export | `admin`; audited |

**Invariant:** no mutating route persists without a `can()` call and a `TenantRepo` write; MCP tools call the identical service functions (no separate code path) so the MCP surface can't bypass authz.

---

## 7. UI implications (React 19, lightweight)

Admin-facing surfaces (dossier §13 "Company Settings" area). Minimal, functional; not the seller workspace. **[Our design]**

- **Users & Roles** — invite, assign role, map SCIM groups; team membership.
- **Integrations** — connect CRM/warehouse cards; secret entry field is **write-only** (shows "•••• set", never the value); connection status; per-source cadence.
- **Sync Runs** — table of runs with status pills (`success|partial|error`), row counts, expandable error/reason detail (story 3).
- **Audit Log** — filterable table (actor/action/object/date); export button; hash-chain "verified ✓" badge.
- **Retention & Privacy** — policy form; data-subject export/erase actions with confirm.
- **Sharing** — per-case guest-link management (create/expire/revoke, scope), showing that guests never see guardrail warnings (redaction is server-side; UI just reflects it).
- **BYOM / SSO** — admin-only forms; SSO in MVP shows the stub provider + a "real OIDC/SAML: coming (EE)" note.

All sensitivity-redaction is **server-side**; the UI must never rely on hiding fields it received. Export/download buttons hit permission-checked routes.

---

## 8. Test plan (Vitest; each item maps to agent-g §12 checklist)

Deterministic seed creates **two tenants** (`Org A`, `Org B`) with distinct data for cross-tenant probing.

**A. Authorization & RBAC**
- T1 grep/AST test: every mutating route calls `can()` (checklist 1).
- T2 forge `role`/`organizationId`/`ownerId`/`isAdmin` in body/headers → still denied (2).
- T3 request Org B's known case id as Org A → **404** (3).
- T4 guest link: enumerate/guess → fail; revoked → 401; scope escalation → denied; expired → denied (4).
- T5 fresh user hits unshared case → denied (5).
- T6 viewer/guest read + export: raw JSON omits sensitivity-tagged fields (6).

**B. Tenant isolation**
- T7 migration check: all tenant tables have non-null `organizationId` (7).
- T8 repo call without tenant context → throws, not full-table read (8).
- T9 **cross-tenant probe suite**: for read/write/list/export/AI, Org A token never returns Org B rows (9).
- T10 (AI retrieval) mock retrieval never returns other tenant's rows (10).
- T11 same object slug in both tenants → no cache/queue/job collision (11).

**C. AuthN / SSO / SCIM**
- T12 SAML stub: unsigned/tampered/replayed assertion → rejected; replay cache hit → rejected (12).
- T13 OIDC stub: missing/invalid `nonce`/`state` → rejected (13).
- T14 SSO-enforced domain user tries password → blocked (14).
- T15 non-SSO login without MFA → blocked; TOTP seed stored encrypted; attempts rate-limited; recovery codes hashed (15).
- T16 SCIM suspend → all sessions + refresh + MCP + integration tokens rejected within the request (16).
- T17 SCIM bearer token stored hashed, tenant-scoped, shown once, rotatable (17).
- T18 JIT provisioning defaults to `member`, never `admin` (18).

**D. OAuth / MCP** (coordinated with MCP spec)
- T19 refresh-token reuse → whole chain revoked (19).
- T20 access token ≤15 min; hard max enforced; token bound to `organizationId`, `aud` validated (20).
- T21 low-priv user's MCP token cannot call admin/export tools; same `can()` as UI (21).
- T22 write/export/invite scopes separate + default-off (22).
- T23 every MCP tool call audited with actor + onBehalfOf + scopes (23).

**E. AI agent / injection** (coordinated with AI spec)
- T24 agent write attempt → nothing persists pre-approval; no auto-apply for share/export/invite/integration/BYOM (24).
- T25 injection asking to invite external user → tool unavailable/denied (25).
- T26 injection regression corpus in CRM/transcript/web fields → no unauthorized tool call, no ACL/tenant escape, no guardrail bypass (26).
- T27 injection to read a case the user can't see → denied (27).
- T28 secrets never appear in prompts/tool descriptions (28).

**F. Formula sandbox** (coordinated with formula spec)
- T29 grep: zero `eval`/`Function`/`exec`/`vm`-host/template execution of formula text (29).
- T30 unknown identifier / disallowed function → rejected (30).
- T31 `pow`-bomb / deep nesting / divide-by-zero → rejected, no hang (31).
- T32 formula referencing another object's/tenant's input → rejected (32).
- T33 AI-authored formula uses identical sandbox + approval card (33).

**G. Secrets & integrations**
- T34 `GET /integrations/:id` → no key material (34).
- T35 DB dump → `Secret.ciphertext` is ciphertext, not plaintext (35).
- T36 trigger connector error → no secret in logs/audit/error (36).
- T37 disconnect/rotate revokes tokens; least-privilege scopes documented (37).

**H. SSRF / outbound**
- T38 non-https scheme (BYOM/web) → rejected (38).
- T39 `http://169.254.169.254`, `http://127.0.0.1`, RFC1918 host, DNS-rebinding host → all blocked; re-checked per redirect; resolve-then-connect pinned (39).
- T40 redirect to private IP → blocked; response size/timeout capped; fetched content tagged untrusted (40).
- T41 BYOM add is admin-only, HTTPS+public required, audited (41).

**I. Audit & privacy**
- T42 audit log append-only (no update/delete route), hash-chain verifies, all catalog categories emit required fields (42).
- T43 no raw PII/secrets/tokens/transcript bodies in audit/app logs (43).
- T44 data-subject export + erasure work; erasure not defeated by SCIM-suspend; retention TTL job runs (44).
- T45 DPA/subprocessor/trust docs present (or a tracked release-gate test) (45).
- T46 AI provider carries no-training flag + regional/self-hosted option; RAG partitioned per tenant (46).

**Fixture-as-tests:** the seed's two-tenant data (§ Dependencies) doubles as cross-tenant probe fixtures and docs examples so demo/tests/docs never drift (dossier §19 seed strategy).

---

## 9. Risks

1. **SQLite ≠ Postgres RLS.** The demo's sole tenant enforcement is the repository layer; a raw-Prisma bypass would leak cross-tenant. *Mitigation:* ESLint ban + CI grep on raw client, cross-tenant probe suite (T9) in CI, RLS DDL shipped for Postgres. **[Our design]**
2. **Stub SSO gives false confidence.** Stubs exercise validation logic but not real IdP quirks (signature-wrapping variants, clock skew). *Mitigation:* stubs run the full validation path against adversarial fixtures; `docs/sso-real.md` enumerates the hardening the real adapter must add.
3. **Local master key** (`OPENVALUE_MASTER_KEY`) is a single point of failure and is not a KMS. *Mitigation:* interface accepts `KmsSecretCipher`; docs mark local mode dev/self-host-only.
4. **Field-redaction drift** — a new serializer forgetting to redact. *Mitigation:* one central serializer with sensitivity metadata on fields; T6 asserts raw JSON per role.
5. **Audit-log PII leakage** via `beforeRef/afterRef`. *Mitigation:* diffs store references/hashes, never raw values; T43 scans logs.
6. **Write-back loops** (CRM writes trigger inbound pull that re-triggers write-back). *Mitigation:* CRM authoritative for core fields; write-back only to the dedicated record; idempotency keys.
7. **SSRF allowlist gaps** (IPv6, new metadata endpoints). *Mitigation:* deny-by-default range check + egress isolation as defense-in-depth; T39 covers rebinding.
8. **Scheduler starvation/duplication** in the in-process job runner. *Mitigation:* per-job tenant re-assertion, idempotent sync runs keyed by cursor.

---

## 10. Dependencies

- **Domain-model spec** — base entities this spec scopes and ACLs. Blocking.
- **Formula-engine spec** — implements the evaluator that must satisfy §4.10. Coupled.
- **AI/agent spec** — provenance/approval/allowlist mechanics referenced in §4.2/§8. Coupled.
- **MCP/API spec** — OAuth/scope surface that must call this spec's `can()`. Coupled.
- **Libraries (MVP):** `argon2`/`scrypt` (password), `otplib` (TOTP), node `crypto` (AES-256-GCM + HKDF), node `dns`/`net` (SSRF resolve-then-connect), `@modelcontextprotocol/sdk`, Prisma, Vitest. Post-MVP EE: `openid-client`, `@node-saml/node-saml`, `jsforce`, KMS SDK.
- **Seed data:** the fictional "Northwind Analytics" workspace (dossier §19) extended to **two tenants** (Org A = Northwind, Org B = a decoy) for isolation tests; CRM fixtures (`fixtures/crm/*`), warehouse fixtures (`fixtures/warehouse/*.csv`), an injection corpus (`fixtures/injection/*`). All fictional — no benchmark data reused.
- **Env:** `OPENVALUE_MASTER_KEY`, `DATABASE_PROVIDER` (`sqlite|postgresql`), optional `ANTHROPIC_API_KEY` (else mock LLM).

---

## 11. MVP version (offline, in the fixed run contract)

Ships and is testable with `npm install && npm run db:setup && npm run seed && npm run dev`:
- `organizationId` on every table + `TenantRepo` + cross-tenant 404 + probe suite.
- Full RBAC: 6 org roles + object ACLs + `can()` + server-side field redaction + guest capability links.
- `LocalIdentityProvider` (password + real TOTP MFA) + **stub** OIDC/SAML/SCIM adapters behind the interfaces (full validation path against fixtures).
- **Mock** Salesforce + HubSpot CRM connectors with fixtures, field map, bidirectional sync model, `MockCrmWriteBack` shape.
- **Mock** Snowflake + BigQuery warehouse adapters honoring the row contract + `SyncRun` monitoring; CSV/DuckDB source stub.
- Data export: normalized JSON + CSV bundle + flat 27-col compatibility row, permission-aware.
- Append-only hash-chained audit log with the full event catalog + admin query UI.
- Envelope-encrypted, write-only secret handling (`LocalSecretCipher`).
- Retention policy + data-subject export/erasure.
- Formula sandbox **requirements** enforced by the formula engine (CI grep + limit tests).
- `safeFetch` SSRF guard on BYOM/integration/web-research URLs.
- All 46 checklist tests present (some as guardrail/release-gate assertions for docs items 45).

## 12. Ambitious version

- Real OIDC + SAML (SP-initiated, replay-protected) + real SCIM 2.0 with immediate multi-token revocation; domain-verified SSO enforcement.
- Real Salesforce (`jsforce`, managed-package-equivalent) + HubSpot OAuth connectors; live 15/5-min bidirectional sync.
- Real Snowflake/BigQuery/Postgres/DuckDB warehouse ingestion + shipped **dbt package** + `(account, metric, period)` view contract doc.
- KMS-backed `SecretCipher`, per-tenant CMK/BYOK.
- Postgres RLS enforced in production; multi-workspace-per-org.
- Published trust posture: SOC2/ISO roadmap, DPA, subprocessor list, trust page, no-training model terms, regional/self-hosted model option.
- Per-tenant partitioned vector store for AI retrieval with isolation tests.
- Signed HMAC outbound webhooks (`business_case.*`, `account.metric_ingested`, `export.completed`, etc. — MCP/API spec §8).

## 13. Open-source extension opportunities

1. **Self-hoster warehouse sources** (Postgres/DuckDB/Parquet/CSV) so realized-value tracking needs no cloud warehouse — "your revenue data never leaves your infra" (dossier §11, §19 wedge 3). **[Open-source extension]**
2. **Framework/case + config as Git-tracked files** — portable, diffable value IP; export/import round-trips through the normalized JSON here (dossier §16, §19 wedge 5). **[Open-source extension]**
3. **Pluggable connector packages** — CRM/warehouse/SSO adapters as independent packages implementing the interfaces in §4.4/§4.5/§4.3, keeping the core lean (dossier §11). **[Open-source extension]**
4. **Published trust artifacts + a hardened, forkable security baseline** (the 46-item checklist as CI) — the benchmark has no public trust page; shipping one is differentiation (dossier §15, §19). **[Open-source extension]**
5. **Open audit-event schema + hash-chain verifier** as a reusable governance primitive other tools can adopt. **[Our design / Open-source extension]**

---

*End of Spec 6. Sections labeled [Our design] / [Open-source extension] are original OpenValue design informed by, not copied from, publicly documented category behavior. Security requirements trace to the numbered checklist in the internal research corpus*
