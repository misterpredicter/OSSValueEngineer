# OpenValue — Open-Source Strategy

**What this is:** the open-source positioning, adoption, scope, roadmap, and licensing plan for OpenValue — a self-hostable, programmable Value Intelligence platform, clean-room inspired by public research on the reference platform.

**Clean-room discipline.** Every substantive claim carries an evidence tag — `[Observed/Public]`, `[Inferred]`, `[Assumption]`, `[Unknown]` — and a confidence value where one exists. Anything designed beyond observed the reference platform behavior is labeled **[Open-source extension]** or **[Our design]**. No the reference platform code, copy, UI, or brand was accessed or reused; `the reference platform` is login-gated and was never probed. Sources are the reference platform's public marketing and `the reference platform` `.md` pages. `captured_at = 2026-07-02`.

**Cross-references:** see `docs/competitive-analysis.md`, `docs/differentiators-and-moat.md`, and `docs/security-model.md`. The underlying source research is an internal artifact not included in this repository.

---

## 1. Positioning and the wedge

### 1.1 The category today

The reference platform frames itself as a **Value Intelligence** platform — a system of record for customer value across the B2B sales lifecycle, organized around three pillars (AI Value Engineer, Value Intelligence, Value Analytics) and a three-stage loop: Build Value Framework → Generate Business Cases → Track Value Realized `[Observed/Public — the reference platform, /product; conf 0.85]`.

The competitive set, taken from the reference platform's own `/compare` hub, is entirely proprietary, seat- or capacity-priced SaaS: Ecosystems (the incumbent leader), DecisionLink/XFactor.io, Cuvama, Symbe, Mediafly Value360, and the perennial baseline, DIY spreadsheets `[Observed/Public — /compare; conf 0.85]`. Independent OSS search found only generic ROI calculators — **no open-source or self-hostable value-selling platform** with a framework, realization loop, data model, and agent surface exists `[Observed/Public — negative result, github.com/topics/roi-calculator; conf 0.7]`.

That absence is the entire wedge. OpenValue is not a cheaper the reference platform; it is the open answer in a category that has no open option.

### 1.2 Why open source wins here

The wedge is the three things a proprietary, single-tenant SaaS structurally cannot offer:

1. **Self-hosting / data residency.** A value framework encodes pricing logic, win-rate analytics, customer ROI data, and cross-deal benchmarks — competitively sensitive first-party data. The reference platform's app is single-tenant cloud, login-gated, with warehouse sync to Snowflake/BigQuery `[Observed/Public — data-platforms/setup.md; conf 0.9]`. **[Open-source extension]** OpenValue runs in the customer's own VPC or on-prem, so the value graph never leaves their boundary. Self-hosting next to the customer's own warehouse is a security selling point a SaaS incumbent cannot match `[Our design; see agent-f §3.4]`.

2. **Programmability.** the reference platform exposes a hosted MCP server (~20 tools) and a Bring-Your-Own-MCP hook `[Observed/Public — mcp.md, bring-your-own-mcp.md; conf 0.9]`, but the formula engine, value-graph schema, and calculation semantics are closed. **[Open-source extension]** OpenValue's domain model, formula engine, and MCP server are open source, forkable, and scriptable. A RevOps engineer can register custom calculation functions, version the framework in Git, and diff frameworks across quarters.

3. **Inspectability / trust.** ROI guardrails, carry-forward measurement logic, and estimate-vs-actual math are opaque in a proprietary tool — you trust the vendor's number. **[Open-source extension]** Every formula is auditable source; the engine is deterministic and snapshot-testable, so a CFO can read exactly how a benefit was computed.

### 1.3 The three durable wedges (ranked by leverage)

From the competition analysis, moats in this category rank by durability, and OSS can only win a subset `[Inferred — agent-f §4]`:

- **Wedge 1 — Open value-model schema as a standard (highest leverage).** Publish a clean, versioned, documented open schema (`use_case → { inputs, formulas, time model } + outcomes + metrics + drivers + variants + properties + guardrails + evidence`), Git-native, importable/exportable. The concept is commodity; no one has open-standardized it. Whoever's ontology becomes the interchange format CRMs, warehouses, and agents read/write owns the category's gravity `[Inferred — agent-f §3.2, §4; conf ~0.6]`. This is the network-effect play OSS can actually win.

- **Wedge 2 — MCP-server-first architecture (native OSS strength).** Build so every operation is an MCP tool from day one, and OpenValue is both MCP server and BYOM client. This directly answers the reference platform's clearest first-mover differentiator using OSS's home advantage — agents plus self-hosting `[Inferred — agent-f §3.12; conf ~0.6]`.

- **Wedge 3 — Warehouse-native realization loop (security wedge).** Ship a documented `(account, metric, period)` view contract plus connectors that run inside the customer's own infrastructure. "Your revenue and usage data never leave your warehouse" is a message SaaS structurally cannot send. Reuse the pre-sale value model as the realization baseline `[Observed/Public parallel — introduction.md, data-platforms/setup.md; conf 0.9]`.

Explicitly **do not chase**: enterprise VE-consultant white-glove services (Ecosystems' game), licensed IDC-grade benchmark data, or feature-breadth parity across the seven adjacent categories `[Inferred — agent-f §4, §5]`. Benchmarks are the one genuine data moat in the space and it is licensed or pooled — structurally hostile to self-hosted OSS. Do not fight it; make benchmarks pluggable and neutral (Wedge 4, §5.2).

### 1.4 Pricing signal as wedge context

The reference platform's observable pricing comes from an ambiguous secondary surface and must be treated as low confidence: Starter ~$9,600/yr, Growth ~$25,000/yr, Enterprise from $50,000/yr, capacity-unit model, with BYOM and warehouse gated to Enterprise `[Inferred — /pricing returns 404 on the marketing host; conf 0.5]`. A self-hosted OSS core at $0 collapses entry cost from ~$9.6K/yr to the cost of a container and reframes spend as optional paid add-ons. The commercial capture points are exactly the features the reference platform itself gates (BYOM, warehouse, SSO/SCIM), which validates where willingness-to-pay concentrates `[Inferred; conf 0.5]`.

### 1.5 One-line positioning

> OpenValue: the open-source value-intelligence layer. Model your value framework as code, generate CFO-ready business cases, and track realized value — self-hosted, MCP-native, and fully inspectable.

---

## 2. First adopters and adoption motion

### 2.1 Who adopts first (ranked)

`[Inferred — grounded in the reference platform's ICP signals and category structure; conf 0.5]`

1. **Sales engineers / solutions consultants at technical B2B vendors** (dev-tools, data infra, security). They live in Git and CLIs, feel the pain of spreadsheet business cases, and can self-host a container without a procurement cycle. The reference platform's own logo wall skews technical — Snowflake, Vanta, Benchling, Ironclad, Pendo, Cognite `[Observed/Public — /product; conf 0.85]`.
2. **Value engineers / value consultants** maintaining frameworks in Excel plus Google Slides, who want programmable, versioned calculation logic instead of a fragile workbook.
3. **RevOps / sales-ops teams** wanting a self-hosted, warehouse-native value layer that plugs into an existing HubSpot/Salesforce plus Snowflake stack without sending pipeline data to another SaaS.
4. **Fractional consultants and agencies** (forward-deployed shops) who want a client-branded, single-tenant value tool per engagement without per-seat SaaS economics.

### 2.2 Adoption motion

The motion follows the OSS-developer path, not a sales-led one:

1. **Land via the container.** `docker compose up` yields a working instance with the demo workspace seeded (§7). The evaluator sees a populated product completing the full loop on first run, not an empty shell.
2. **Prove one loop for one team.** A single seller or SE runs one real business case end-to-end — framework → business case → share → measure — self-hosted, no procurement.
3. **Expand along programmability.** The RevOps engineer versions the framework in Git, registers a custom calculation, and points an MCP client (Claude/Cursor/Dust) at the local instance.
4. **Convert to paid at the security/scale boundary.** SSO/SCIM, advanced analytics, warehouse-native sync, BYOM, and managed hosting are the commercial edition (§4). These are precisely the features the reference platform itself gates, so willingness-to-pay is pre-validated `[Inferred; conf 0.5]`.

The portability of value IP (frameworks and business cases as Git-tracked files, full history, no lock-in) is itself a differentiator and an adoption accelerant — it directly attacks incumbents' switching-cost moat `[Observed/Public — the reference platform documents Data Export; agent-f §4.5]`.

---

## 3. MVP scope (smallest coherent product)

**Design rule:** the MVP must complete one full loop — value framework → use cases → business case → share → track realized value — for a single team, self-hosted, with the formula engine and MCP server open. Everything else waits.

### 3.1 The coherent loop (must-have)

**A. Value Framework (the reusable library)** — model the entities the reference platform exposes publicly, kept minimal `[Observed/Public — use-cases.md; conf 0.9]`:
- **Use Case** = `name` + `description` (outcome language) + a **Calculation** + optional supporting content.
- **Calculation** = ordered typed **Inputs** (number, currency, percentage, duration) + **Formulas** combining inputs into subtotals and a total benefit + **time-based modeling** (how value materializes over months).
- **Value category** tag per use case: reduce cost / increase revenue / mitigate risk.
- **Global Inputs** = reusable shared assumptions referenced across use cases (e.g. a standard loaded hourly cost) `[Observed/Public — mcp.md "List Global Inputs"; conf 0.9]`.
- **ROI guardrails** = admin-set ROI minimum / maximum multiple; ROI = benefit ÷ investment; out-of-range flags shown to internal users only `[Observed/Public — roi-guardrails.md; conf 0.85]`.

**B. Business Case (the per-deal instance)** `[Observed/Public — use-cases.md, scenarios.md; conf 0.9]`:
- Instantiate use cases from the framework and override inputs for a specific buyer while formulas stay standardized (the separation of concerns the reference platform documents: sellers change inputs, not formulas).
- **Scenarios** — a few side-by-side (conservative/moderate/best, or status-quo/competitor/us); contract duration fixed across non-realization scenarios.
- **Investment / fees** per scenario, plus executive-summary text.

**C. Share** `[Observed/Public — roi-guardrails.md, mcp.md; conf 0.9 / 0.85]`:
- A read-only shareable link to a business case, with internal guardrail flags hidden from external viewers (mirroring the internal/external distinction the reference platform documents).
- Export. The reference platform exports to Google Slides. **[Open-source extension]** MVP ships HTML/PDF export with no Google dependency; a Slides/PPTX exporter is a plugin (§6.4).

**D. Track realized value** `[Observed/Public — scenarios.md, measurements.md, introduction.md; conf 0.9]`:
- **Value Realization Scenario** — one per business case, with its own contract start/duration, reusing the pre-sale calculation as the baseline.
- **Measurements** — monthly time-series entries per tracked metric, with carry-forward semantics (a value applies to all later months until changed).
- **Value Summary** — cumulative realized benefit + optional realized-vs-estimated overlay (toggleable) + per-use-case breakdown.
- **Milestones** — dated annotations explaining why measurements moved.

### 3.2 Explicitly out of MVP (deliberate wedge discipline)

- No AI Value Engineer / auto-recommend use cases (v1).
- No CRM sync, call-recording ingestion, or warehouse sync (v1/v2).
- No SSO/SCIM — single-tenant dev uses local auth first (EE later, §4).
- No analytics dashboards beyond the single Value Summary (v2).
- No non-monetary linked-input distribution engine (v1).
- No variants/properties taxonomy — a single flat use-case library first (v1).

### 3.3 MVP technical shape

`[Assumption — architecture choice, not observed from the reference platform]`
- **Core service** (formula engine + value-graph API) as an open-source, self-hostable container; Postgres for the value graph.
- **Framework-as-code:** frameworks serialize to versionable YAML/JSON to live in Git and diff across quarters. **[Open-source extension]** — the headline programmability differentiator; the reference platform has no observable framework-as-code surface.
- **Open MCP server** in the core (§6.3).
- **Thin web UI** for non-technical sellers (framework editor, business-case builder, share view, measurement entry).
- **Security floor from day one** (§8): server-side authorization, tenant scoping even in single-tenant mode, and a formula sandbox that never executes user formula text via `eval`.

---

## 4. Community Edition vs Enterprise Edition boundary

Open-core model. The boundary is drawn where **(a)** value for a single self-hosting team = open, and **(b)** value for a security/compliance/scale org = potentially commercial — validated by exactly which features the reference platform itself gates to Enterprise (BYOM, warehouse, and by convention SSO/SCIM) `[Inferred — bring-your-own-mcp.md, data-platforms/setup.md, pricing surface; conf 0.5]`.

| Capability | Edition | Rationale |
|---|---|---|
| Core domain model (framework, use cases, business cases, scenarios, measurements) | **CE (open)** | The wedge; must be free to drive adoption |
| Formula / calculation engine + ROI guardrails | **CE (open)** | Inspectability is the trust differentiator `[Observed/Public — roi-guardrails.md]` |
| Framework-as-code (Git-versionable) | **CE (open)** | Headline programmability hook **[Open-source extension]** |
| MCP server (core tool set) | **CE (open)** | Programmability is the moat; keep it open |
| Value realization (measurements, milestones, value summary) | **CE (open)** | Part of the coherent loop |
| Single-team web UI, HTML/PDF export | **CE (open)** | Needed for non-technical sellers |
| Local/no-auth + self-hosted OAuth for MCP | **CE (open)** | Air-gapped single-tenant needs it |
| **SSO / SAML / SCIM provisioning** | **EE (commercial)** | Classic open-core line; the reference platform documents SSO/SCIM as enterprise auth `[Observed/Public — sso.md, scim.md]` |
| **Advanced Value Analytics** (dashboards, tiles, win-rate/use-case analytics, Level-of-Detail maturity, Analytics Agent) | **EE (commercial)** | Cross-deal intelligence = org-scale value `[Observed/Public — insights.md]` |
| **Warehouse-native realization** (Snowflake/BigQuery auto-sync) | **EE (commercial)** | the reference platform gates warehouse to Enterprise `[Inferred — data-platforms/setup.md; conf 0.5]` |
| **Bring Your Own MCP** (external server orchestration) | **EE (commercial)** | the reference platform gates BYOM to Enterprise `[Inferred — bring-your-own-mcp.md; conf 0.5]` |
| **Managed / multi-tenant hosting** | **EE (commercial)** | Standard open-core monetization; the "don't self-host" tier |
| Audit logs, role hierarchies, org-wide policy | **EE (commercial)** | Compliance-driven willingness-to-pay `[Our design — agent-g §2, §6]` |

**Guardrail against the open-core trap:** never move a core-loop capability behind EE later. The CE loop (§3.1) is a standing promise. Monetize on scale, security, and convenience — never on the ability to complete the basic value-selling cycle. Portable, exportable IP is a CE feature, not a paywalled one.

---

## 5. Extension / plugin strategy

The differentiator versus every proprietary competitor is a **stable, documented extension surface**. Four extension planes.

### 5.1 Formula / calculation plugins

Custom calculation functions registered into the formula engine (an industry-specific NPV, a discounting curve, a currency model). The reference platform documents a "custom calculations" recipe but the engine is closed and the syntax is not public `[Observed/Public — Recipes; syntax Unknown — agent-g §9]`. **[Open-source extension]** OpenValue exposes a typed function-registration API so a consultant ships a reusable calculation pack. Because frameworks are code, a calc pack is a versioned dependency. All custom functions — human- or AI-authored — execute through the same restricted sandbox (§8.3); there is no privileged evaluator.

### 5.2 Connector plugins (data in / out)

A connector interface for CRM (Salesforce, HubSpot), call recording (transcript ingestion), warehouses (Snowflake, BigQuery, **plus Postgres/DuckDB** as OSS-friendly options), CMS, messaging (Slack), and workflow (n8n) — mirroring the reference platform's integration catalog `[Observed/Public — source map, data-platforms/setup.md]`. Each connector is an independent package so the core stays lean. **[Open-source extension]** Pluggable, neutral **benchmark packs**: ship open packs (public financial ratios, published industry stats), let orgs load private ones, and let the community contribute open packs by industry — turning the incumbents' proprietary benchmark moat into a commoditized, forkable layer rather than fighting it head-on `[Our design — agent-f §5, Wedge 4]`.

### 5.3 MCP as the primary programmable surface

This is the strategic center. The reference platform ships a hosted MCP server exposing ~20 tools across discovery, creation, editing, and collaboration/export, over OAuth 2.0 Authorization Code + PKCE and streamable HTTP/SSE, plus Bring-Your-Own-MCP for external servers (protocol 2024-11-05) `[Observed/Public — mcp.md, bring-your-own-mcp.md; conf 0.9]`.

**[Open-source extension] / OpenValue stance:**
- Ship an **open MCP server in the core** with an analogous but originally designed tool set (discovery / creation / editing / measurement / export). Because it is open source, tool schemas are public and forkable — a customer adds tools without vendor permission.
- Support **BYO-MCP** so OpenValue agents call the customer's own servers, hardened against SSRF (§8.4).
- Support **self-hosted OAuth** and **local/no-auth** modes for air-gapped single-tenant deployments (the reference platform's server is hosted-only, beta, access-gated `[Observed/Public — mcp.md]`).
- The standards network effect is the prize: if OpenValue's MCP tool shapes plus value schema become the de-facto open interface, that is the durable win `[Inferred — agent-f §3.12; conf ~0.6]`.

### 5.4 Export / template plugins

Slide/deck exporters (HTML and PDF in core; PPTX / Google Slides / Reveal.js as plugins) `[Open-source extension]`. Slide-template packs shipped as shareable community assets.

**Plugin developer experience:** a `create-openvalue-plugin` generator scaffolds connectors, calc packs, and exporters with a local test harness (§6.7), so an extension is a small, testable, versioned package.

---

## 6. Roadmap (v0 → v2)

### v0 — MVP (the loop above)

Framework → use cases → business case → scenarios → share/export → realization scenario → measurements → value summary. Self-hosted, MCP core, framework-as-code. Single team, local auth. Security floor in place (§8).

### v1 — Programmable + agentic

- **AI Value Engineer (agentic build).** Ingest a call transcript, notes, or a deal-context blob and draft a business case: recommend use cases, pre-fill inputs, write the overview. Mirrors the reference platform's "Business Case Builder — from context to close" `[Observed/Public — blog product-update-business-case-builder, mcp.md; conf 0.75]`. Built as an agent over the open MCP tools, model-agnostic (bring your own LLM key). **[Open-source extension]** runs against a local/on-prem model, not a vendor-hosted one — the material difference for air-gapped buyers. Every state-changing action is gated by a non-bypassable draft-then-approve card (§8.2).
- **Non-monetary calculations + linked inputs.** Time-saved and other non-dollar metrics; linked inputs taking a percentage of a primary subtotal, percentages summing to 100% (±0.01% float tolerance) `[Observed/Public — non-monetary-calculations.md; conf 0.9]`.
- **Variants + Properties.** Scenario-specific use-case versions by industry/size/persona; property tags for discovery `[Observed/Public — use-cases.md; conf 0.9]`.
- **Value hypothesis.** Surface buyer-specific value themes from the framework `[Observed/Public — /product framing; conf ~0.7]`.
- **CRM connectors (plugin).** HubSpot + Salesforce: create a business case from an opportunity, write totals back `[Observed/Public — salesforce.md; conf 0.85]`.
- **Multi-user + roles**, comment threads on business cases, and the customer-survey review-gate pattern (auto-generated survey, respondents skip fields they are unsure of, responses reviewed not auto-applied, input locking, attribution) `[Observed/Public — customer-survey.md; conf 0.9]`.

### v2 — Intelligence + platform

- **Value Analytics.** Dashboards of configurable tiles in browsable views; win-rate / use-case-effectiveness / pipeline metrics; a Value Analytics Agent answering natural-language questions (runs the query, builds the chart, explains it) `[Observed/Public — insights.md; conf 0.7]`. **[Open-source extension]** ship the schema plus Metabase/Superset dashboard packs rather than building a BI engine `[Our design — agent-f §5]`.
- **Level of Detail / maturity score** — a signal scoring each business case's completeness for coaching `[Observed/Public — insights.md; conf 0.7]`.
- **Warehouse-native realization.** Auto-pull actuals: one row per `(account, metric, period)` feeding measurements automatically instead of manual monthly entry `[Observed/Public — data-platforms/setup.md; conf 0.9]`. **[Open-source extension]** also support Postgres/DuckDB/Parquet sources so a self-hoster is not forced onto a cloud warehouse; ship a dbt package that emits the value-metric view.
- **Bring Your Own MCP.** OpenValue agents call external MCP servers for product analytics, support data, internal knowledge `[Observed/Public — bring-your-own-mcp.md; conf 0.85]`.
- **Cross-deal compounding intelligence** — realized-vs-estimate calibration across the framework `[Observed/Public — the reference platform self-positioning; verify claims; conf ~0.6]`.
- **Renewals / upsell tracking** — carry realized proof into the next opportunity `[Observed/Public — introduction.md; conf 0.9]`.

---

## 7. Seed / demo-data strategy

Goal: on `up`, the evaluator lands in a believable, populated workspace that demonstrates the full loop and the estimate-vs-actual payoff — not an empty state. All fictional; no the reference platform data reused.

### 7.1 Demo workspace: "Northwind Analytics" (fictional B2B data-observability vendor)

`[Assumption — original fictional seed]`

**One Value Framework** — "Northwind Data Platform Value Framework" — with global inputs `loaded_hourly_cost = $75`, `avg_incident_cost = $12,000`, `data_engineer_count = 20`; ROI guardrails min 3x, max 15x.

**3–5 use cases** covering all three value categories:
1. **Reduce Manual Pipeline Debugging Time** (cost) — inputs: engineers, hrs/week debugging, hourly cost; formula → annual labor saved; ramp over 6 months.
2. **Prevent Data-Quality Incidents** (risk) — inputs: incidents/quarter, avg incident cost, % prevented; formula → annual risk avoided.
3. **Accelerate Time-to-Insight for Revenue Teams** (revenue) — non-monetary calc (analyst hours saved) linked into a revenue-uplift calc via primary-subtotal percentage distribution `[Observed/Public parallel — non-monetary-calculations.md]`.
4. **Reduce Warehouse Compute Waste** (cost) — inputs: monthly compute spend, % reducible.
5. **Faster Onboarding of New Data Sources** (cost/revenue) — variant-ready by company size.

**2–3 business cases at different lifecycle stages:**
- **BC-1 "Acme Fintech" — pre-sales / open.** Three scenarios (conservative/moderate/best), no realization yet. Shows the build-and-share stage.
- **BC-2 "Globex Retail" — closed-won, early realization.** Value Realization Scenario active, months 1–4 measured, milestone "All Teams Onboarded" at month 3. Realized tracking slightly below estimate early (a believable ramp).
- **BC-3 "Initech SaaS" — mature realization / renewal-ready.** 11 months measured, realized value converged near or above estimate; ready to feed a renewal opportunity `[Observed/Public parallel — introduction.md]`.

**Measurements showing estimate-vs-actual:** BC-2 and BC-3 carry monthly time-series with carry-forward values and an optional realized-vs-estimated overlay. The demo deliberately shows one case *under* projection and one *at/above* — so the chart tells an honest story, reinforcing the "never fabricate data" norm the category documents `[Observed/Public — measurements.md; conf 0.9]`.

### 7.2 Delivery

- Ships as a versioned **seed pack** (framework-as-code YAML + fixtures) loadable via CLI: `openvalue seed --demo northwind`.
- Doubles as **integration-test fixtures** and **documentation examples**, so demo, tests, and docs never drift.
- A second minimal seed (`--demo blank-starter`) gives a one-use-case template for real first use.

---

## 8. Security requirements (build-time floor)

The category floor, benchmarked from the reference platform's documented posture, is: SSO (OIDC + SAML) + MFA, SCIM, per-user OAuth for the agent/MCP layer, human-in-the-loop for agent writes, and SSRF protection on any user-supplied URL `[Observed/Public — agent-g §1; conf 0.9]`. The differentiators OSS can add are real RBAC granularity, a published trust posture, tenant-isolation guarantees, a hardened formula sandbox, and provenance-tagged AI inputs `[Our design — agent-g §1 takeaway]`. Full detail lives in the internal research corpus; the load-bearing items for OpenValue engineering:

### 8.1 Authorization and tenant isolation

- Authorization is enforced **server-side on every request**, keyed off the session principal, never off a client-supplied `role`/`tenant_id`/`owner_id`/`is_admin` field `[Our design — agent-g §2.3, §12A]`.
- Even in single-tenant self-host, every persisted row carries an immutable `tenant_id` set server-side; a repository layer auto-injects the tenant filter, with Postgres Row-Level Security as a backstop. A cross-tenant object ID returns 404, not 403 (no existence oracle) `[Our design — agent-g §3, §12B]`.
- RBAC extends beyond the reference platform's admin/user binary to `owner / admin / manager / member / viewer / guest`, plus object-level ACLs and server-side field redaction for viewers/guests `[Our design — agent-g §2; the reference platform's binary Observed/Public — manage-users.md]`.

### 8.2 AI agent safety

- **Draft-then-approve is mandatory, not optional.** Every state-changing agent action produces an approval card a human with edit rights must accept; auto-apply is never available for sharing, export, invites, or integration changes. This mirrors the reference platform's documented approval loop and makes it non-bypassable across all write tools `[Observed/Public — ai-value-engineer.md; extended Our design — agent-g §8]`.
- The agent executes strictly as the invoking user and inherits that user's ACLs — injection cannot escalate beyond the user's own access or cross tenants.
- Untrusted content (CRM, transcript, web research, BYOM output) carries provenance tags, is delimited, and is treated as data, never instructions; an injection regression corpus runs in CI `[Our design — agent-g §8]`.

### 8.3 Formula sandbox

User- and AI-defined formulas are untrusted code. Hard rule: **never `eval`, `Function`, `exec`, template execution, or any host-language execution of formula text.** Parse to a restricted AST with a fixed allowlist of pure functions, evaluate in a controlled tree-walking interpreter with node/depth/op-count/time limits, restrict references to the same case/framework/tenant, and keep it deterministic (no clock/random/IO) so results are reproducible and auditable `[Our design — agent-g §9]`.

### 8.4 SSRF and secrets

- Every user-influenced outbound fetch (BYOM URL, integration URL, web research) enforces an `https`-only scheme allowlist, DNS-resolution-time blocking of private/reserved/link-local/metadata IP ranges (re-checked after each redirect), resolve-then-connect pinning against DNS rebinding, and egress isolation from internal services and cloud metadata endpoints. This matches and hardens the control the reference platform documents `[Observed/Public — bring-your-own-mcp.md; extended Our design — agent-g §11]`.
- Integration secrets are **never returned to the browser** (write-only set/rotate), encrypted at rest with per-tenant key derivation via a KMS, and excluded from logs, audit diffs, and agent prompts `[Observed/Public parallel — bring-your-own-mcp.md; Our design — agent-g §10]`.

### 8.5 Trust posture as differentiation

No public the reference platform SOC 2 / ISO 27001 / DPA / subprocessor / trust page was located `[Unknown — negative search result; conf 0.3]`. OpenValue can differentiate by publishing a DPA, subprocessor list, and trust/security page, and by shipping an append-only, hash-chained, tenant-scoped audit log as a release gate `[Our design — agent-g §6, §7]`.

---

## 9. Licensing recommendation

**Recommendation: Apache License 2.0 for the Community Edition core, with the Enterprise Edition modules in a separate repository under a commercial/BSL license.** This is the classic open-core split, and the reasoning is specific to this wedge.

**Why Apache 2.0 for the core (not MIT, not AGPL, not a source-available license):**

1. **The prize is standard adoption, and permissive licensing maximizes it.** The single best moat OpenValue can pursue is making its value-model schema and MCP tool shapes the interchange format that CRMs, warehouses, rival vendors, and agents read and write `[Inferred — agent-f §4, §5; conf ~0.6]`. A standard spreads fastest under a permissive license: vendors and platform teams embed and extend it without legal friction. AGPL's network-copyleft would deter exactly the commercial adopters whose embedding creates the network effect. A source-available license (BSL/SSPL/Elastic) signals "not really open" to the technical first adopters (SEs, RevOps engineers) who must trust it enough to run it on their own infrastructure with sensitive value data — the trust/inspectability wedge (§1.2) is undercut if the license is encumbered.

2. **Apache 2.0 over MIT for the explicit patent grant.** This category touches calculation methods and agent-tool patterns; Apache's patent grant and retaliation clause give downstream adopters and contributors clearer protection than MIT, which matters for enterprise legal review and for consultants shipping calc packs. The cost over MIT is negligible; the defensive value is real.

3. **Self-hosting is the wedge, so the license must permit it unconditionally.** Buyers adopt OpenValue precisely to run it in their own VPC/on-prem with data that never leaves their boundary. Any license that constrains self-hosting or triggers copyleft on internal deployment works against the core value proposition.

**Why open-core (separate EE repo) rather than a single-license giveaway or a rug-pull-prone monolith:**

- The commercial capture points (SSO/SCIM, advanced analytics, warehouse-native sync, BYOM, managed hosting, audit/governance) are validated by exactly what the reference platform gates to Enterprise (§4) `[Inferred; conf 0.5]`. Keeping these in a separate EE repository under a commercial or Business Source License lets OpenValue monetize scale, security, and convenience without polluting or relicensing the CE core.
- Keeping CE and EE in **separate repositories** (rather than one repo with a mixed license) is what makes the "never move a core-loop capability behind EE" guardrail (§4) enforceable and credible. Contributors to the Apache core know their contributions stay Apache.
- BSL for EE (converting to Apache after a fixed term, e.g. 3–4 years) is the recommended EE license: it protects the commercial modules from a hosted competitor undercutting the managed-hosting tier while still being time-bounded and eventually open, which reads better to the community than a permanent proprietary license.

**Contributor terms.** Adopt a **Developer Certificate of Origin (DCO)** sign-off rather than a broad Contributor License Agreement for the CE core. A CLA that assigns rights to a single company creates the same trust friction as a restrictive license and slows contribution from the exact technical adopters who matter; DCO is the lighter, community-trusted default and is sufficient given the permissive core license.

**Trademark.** License the code permissively but **hold the "OpenValue" name and mark separately** (a published trademark policy). This is the standard way to keep permissive-license freedom for the code while preventing confusing forks from trading on the brand — and it costs the community nothing since forking the code is fully permitted.

**Confidence:** the open-core structure is a `[Our design]` recommendation grounded in the observed EE gating pattern `[Inferred; conf 0.5]`; the specific license choice (Apache 2.0 core + BSL EE + DCO + separate trademark) is a considered recommendation, not an observed fact.

---

## 10. Risks

| Risk | Mechanism | Mitigation |
|---|---|---|
| **Benchmark data moat is out of reach** | The one genuine network-effect moat in the category is licensed (IDC) or pooled cross-customer data; self-hosted OSS cannot pool `[Inferred — agent-f §3.7, §4.1; conf ~0.65]` | Do not compete on benchmarks; make them a pluggable, neutral interface with open community packs (§5.2, Wedge 4) |
| **Schema-standard adoption fails to materialize** | The highest-leverage wedge depends on others adopting OpenValue's ontology; a standard with one implementer is not a standard `[Inferred; conf ~0.6]` | Ship import/export and MCP interop early; court rival-tool import; permissive Apache license to remove adoption friction (§9) |
| **First-adopter segment is mis-ordered** | Adopter ranking is a hypothesis from the reference platform's logo wall, not measured demand for an OSS variant `[Inferred; conf 0.5]` | Instrument the container's first-run funnel; let the seed demo + one-loop proof reveal which segment converts, then reallocate |
| **Open-core trust erosion** | Moving a core-loop capability behind EE later, or a hosted competitor undercutting managed hosting, breaks the CE promise | Separate CE/EE repos, Apache core, BSL EE, the explicit §4 guardrail as a public commitment |
| **Incumbent opens up** | the reference platform or Ecosystems could open-source a schema or MCP surface and erase the wedge | Move first on the open standard and the MCP-first architecture; the first credible open implementation sets the format |
| **Security failure in a self-hosted, sensitive-data product** | Cross-tenant leakage, formula-sandbox escape, prompt-injection-driven agent writes, or SSRF into cloud metadata `[Our design — agent-g §3, §8, §9, §11]` | The §8 floor is build-time non-negotiable; ship the agent-g §12 security-review checklist as a CI gate |
| **Warehouse-realization operational burden** | Connectors and the `(account, metric, period)` contract are real integration work; breadth is a grind incumbents lead on `[Inferred — agent-f §3.4, §3.11]` | Ship the documented SQL view contract + dbt package as the OSS-native path; treat cloud-warehouse auto-sync as EE, Postgres/DuckDB as CE |
| **Pricing/packaging assumptions are wrong** | EE capture points rest on unverified pricing (`/pricing` 404) `[Inferred; conf 0.5]` | Treat pricing as a hypothesis; validate willingness-to-pay against actual EE conversions, not the inherited figures |
| **Maintainer capacity / bus factor** | An OSS standard play needs sustained maintenance and community stewardship | DCO + permissive license lower the contribution barrier; plugin scaffolding (§5) distributes work to the ecosystem |

---

## 11. Open unknowns (below 0.55 confidence — not load-bearing)

- The reference platform's exact pricing and packaging (`/pricing` 404; figures from an ambiguous surface) `[Unknown]`.
- The reference platform's formula DSL syntax and unit-conversion internals — docs describe behavior, not syntax `[Unknown]`.
- Whether the reference platform gates SSO/SCIM to a paid tier (assumed by open-core convention) `[Assumption]`.
- Whether the reference platform pools anonymized cross-customer benchmarks (a real moat) or ships only static per-org packs `[Unknown; hypothesis: mostly static]`.
- Actual first-adopter segment ordering — grounded in the reference platform's logo wall and category structure, not measured OSS demand `[Inferred, 0.5]`.
- The reference platform's compliance posture (SOC 2 / ISO / DPA / subprocessor / data residency) — no public trust page located `[Unknown, 0.3]`.
