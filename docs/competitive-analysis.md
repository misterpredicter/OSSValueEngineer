# OpenValue — Competitive Analysis

Clean-room competitive map for **OpenValue**, an original open-source Value Intelligence platform inspired only by *public* research on the reference platform and its named competitors. This document synthesizes the internal research corpus (primary), the internal research corpus, and the internal research corpus.

**Evidence discipline.** Every restated claim keeps its tag: `[Observed/Public]` (seen in public marketing/docs), `[Inferred]` (reasoned from public evidence), `[Assumption]`, `[Unknown]`. Competitor cells derived from vendor marketing are self-serving and tagged as such. Anything OpenValue would build beyond observed the reference platform behavior is labeled **[Our design]** or **[Open-source extension]**. No proprietary text, UI, or brand is reproduced. Concrete mechanisms only, no marketing adjectives. `captured_at = 2026-07-02`.

---

## 1. Competitive category map

"Quantify and communicate customer value" is not one market. It is at least seven adjacent categories that overlap on that job. The reference platform sits in category A and reaches into B, C, D, and E. OpenValue's thesis is not to match breadth across all seven, but to be the **open, agent-native, self-hostable value-model layer** the others integrate with. `[Inferred — synthesized from F§1, F§5]`

### A. Pure value-selling / value-management platforms (the home category)
This is where the reference platform and OpenValue live. Full or partial lifecycle coverage of quantified value: framework → business case → (sometimes) realization. `[Observed/Public — F§1]`

- **Ecosystems** (ecosystems.io) — the incumbent leader. Pre-sale Discovery, Collaborative Value Assessment (CVA), a "Virtual Value Engineer," a Value Content Library that converts spreadsheet ROI/TCO models into modular templates, and post-sale value realization. Consultant-led, IDC-partnered benchmark libraries, built for large value-engineering (VE) teams. Matches or beats the reference platform on lifecycle breadth, benchmarks, and collaboration maturity. `[Observed/Public — ecosystems.io, F03]`
- **Cuvama** (cuvama.com) — AI-native, discovery-first. Links discovery inputs to quantified value drivers; a value-case module where narrative and numbers update together; customer-success success plans plus value-realization tracking; CRM-embedded. The closest architectural analog to the reference platform. `[Observed/Public — cuvama.com, F05]`
- **DecisionLink / ValueCloud → XFactor.io** — legacy enterprise (large Fortune-500 base). Embeddable ROI calculators, tear sheets, executive business cases, since folded into XFactor's broader GTM platform. The reference platform claims it stalled ("no major product innovation since ValueCloud 5.0 in 2021"); treat the stall as `[Inferred, 0.6 — competitor framing, F08]`.
- **Symbe** — AI-assisted business-case/proposal document generation, template-driven, collaborative co-creation with prospects, transparent per-seat pricing (~$98–134/seat/mo per public review sites). Narrow: no reusable framework layer, no value realization, no cross-deal intelligence per the reference platform's framing. `[Observed/Public — the reference platform compare page + G2, F06]`
- **Mediafly (Value360)** — value selling as one of four modules inside a revenue-enablement suite; calculator-based frameworks on a revenue-BI reporting layer; enterprise scale. `[Observed/Public — the reference platform compare page, F07]`
- Also named in the market: ValueCore, The ROI Shop, ROI Selling (ValueNavigator), Genius Drive. `[Observed/Public — search results, F§1]`

### B. Business-case / proposal / CPQ tooling (overlaps pre-sale output)
- Proposal software (PandaDoc, Qwilr, Proposify) — document generation plus e-sign; no value model. `[Observed/Public — F§1]`
- CPQ (Salesforce CPQ, DealHub, Conga) — pricing/quoting/configuration; owns the commercial terms a business case references but carries no ROI narrative or realization. `[Observed/Public — F§1]`

### C. Revenue intelligence (Gong, Clari, Chorus)
Owns the call-recording and pipeline signal the reference platform *ingests* (transcripts feed Deal Context). They analyze conversations and forecast; they do not build structured value models. A potential upstream data supplier, or a threat if they extend into value modeling. `[Inferred — F§1, B14]`

### D. Customer-success / value-realization platforms (Gainsight, Catalyst, Vitally)
Own post-sale health, adoption, success plans, renewals. This is where a value platform's post-sale ambition collides with entrenched incumbents. `[Inferred — F§1]`

### E. BI / analytics (Tableau, Looker, Power BI, warehouse-native apps)
Generic dashboards and NL query. A "Value Analytics Agent" is a domain-narrowed NL-query-over-value-data slice of this category, not a new BI engine. `[Inferred — F§1, F14]`

### F. CRM-native (Salesforce, HubSpot)
The system of record everyone integrates into. A "business case object" could in principle be a custom object here (the reference platform pushes `OpenValue_Business_Case__c` to Salesforce). The category bet is that value intelligence needs a dedicated system rather than a CRM custom object. `[Observed/Public — B34; Inferred bet]`

### G. Status quo: spreadsheets
Excel/Sheets ROI models. Still the dominant real competitor by usage. Every vendor positions against it. No collaboration, no compounding value IP, output quality varies by rep. `[Observed/Public — F09, F§1]`

**Where OpenValue plays:** compete inside category A on *openness, agent-nativeness, and self-hosting* rather than breadth; **integrate** with B (consume commercial terms) and C (consume transcripts/signals) rather than rebuild them; use the warehouse-fed realization loop as the wedge into D's turf; ship the schema plus open-BI packs instead of building E; be the value-object layer F lacks; and beat G on collaboration, compounding, and zero lock-in. `[Inferred / Our design — F§5]`

---

## 2. Per-category functional comparison

For each dimension: what the category does, how the leaders execute it, whether it is commodity or differentiated, and the OSS opportunity for OpenValue.

### 2.1 Core workflow (framework → business case → realization)
- **Category norm.** The strong players run a three-stage spine: build a reusable value framework, generate per-deal business cases, track realized value. The reference platform renders it as *Build Value Framework → Generate Business Cases → Track Value Realized*; Ecosystems and Cuvama cover the same arc. `[Observed/Public — B§1, F03, F05]`
- **Execution differences.** Ecosystems is consultant-led and VE-team-heavy; Cuvama is discovery-first and AI-native; the reference platform's framing is "a value team on every deal" (rep self-service). Symbe and Mediafly cover only the pre-sale slice with depth. `[Observed/Public — F§1]`
- **Commodity vs differentiated.** The workflow *concept* is commodity across category A. Execution polish (who can run the loop without a specialist) is a treadmill, not a moat. `[Inferred — F§3.9]`
- **OSS opportunity.** OpenValue's differentiator is not the loop but making the loop's core object model *open and versionable as code*. The single coherent loop (framework → use cases → business case → share → track realized value) is the MVP. **[Our design — H§2.1]**

### 2.2 Pre-sale coverage
- **Category norm.** Account research, discovery, value hypothesis, use-case selection, ROI modeling (inputs/formulas/time), scenarios, ramping, investments/payback, customer collaboration, and slide/present output. The reference platform covers all of these as explicit modules; Ecosystems and Cuvama cover most; Symbe and Mediafly cover the business-case/proposal end. `[Observed/Public — B§3, B§6, F matrix]`
- **Soft spots even in the leader.** Qualification and pre-close mutual-action planning are conceptual/partial in the reference platform (no dedicated module); coaching/enablement is analytics-adjacent, not first-class. `[Inferred — B§3, B§9]`
- **Commodity vs differentiated.** Business-case generation is commodity capability. The differentiated *mechanism* worth borrowing is the reuse contract: a use case authored once (formulas fixed) instantiated per deal (inputs overridden). `[Observed/Public — B07, F12]`
- **OSS opportunity.** Full pre-sale modeling in CE; the value-hypothesis and AI-drafting layers are v1, built over open MCP tools with a bring-your-own-model agent (matters for air-gapped buyers). **[Open-source extension — H§3 v1]**

### 2.3 Post-sale coverage (value realization)
- **Category norm.** Promised-vs-delivered tracking, monthly measurements, milestones, QBR/renewal/expansion narratives. The reference platform, Ecosystems, and Cuvama all reach post-sale; Gainsight owns the CS turf from the other direction; Symbe and DecisionLink largely stop at close. `[Observed/Public — F matrix, B§3]`
- **The load-bearing mechanism.** the reference platform reuses the *pre-sale calculation as the realization baseline*: a Value Realization Scenario lives inside the same business case, copies the calculations, runs on its own contract dates, and takes monthly time-series actuals that carry forward until changed. Percentage-based pre-sale calcs optionally convert to absolute measurable metrics; milestones annotate the curve; a Value Summary overlays realized vs estimate. `[Observed/Public — F13, B26, B27, B28, H08, H09]`
- **Commodity vs differentiated.** Differentiated *in combination* — most business-case tools end at close. The specific reuse-the-model-as-baseline mechanic is the actual differentiator vs proposal tools. `[Inferred — F§3.3]`
- **OSS opportunity.** If OpenValue's schema is built for realization from day one, realization is nearly free (same schema, new time-series inputs). CE ships measurements, milestones, and Value Summary; warehouse auto-sync of actuals is v2/EE. **[Our design — H§2.1D, H§5]**

### 2.4 Data model (the value-framework schema)
- **Category norm.** A reusable library of value building blocks. Ecosystems calls it a Value Content Library; Cuvama models value drivers; the reference platform models use cases. `[Observed/Public — F03, F05, F12]`
- **Observed the reference platform ontology.** **Use Case** = narrative layer (outcomes language) + calculation engine (typed inputs, formulas, time-based accrual) + supporting content (customer examples, stats, notes). Separation of concerns: sellers customize inputs but cannot change the underlying formulas or content. **Variants** = scenario/persona/industry versions of a use case. **Properties** = multi-dimensional tags (industry, persona, product line, value category: cost reduction / revenue growth / risk mitigation; typically 2–4 per use case). **Global Inputs** = reusable shared assumptions referenced across use cases (editing one propagates). **ROI guardrails** = admin-set min/max ROI multiple bounds, flagged to internal users only. **Non-monetary calculations** via a primary subtotal linkable into monetary calcs. `[Observed/Public — F12, B07, B08, B10, B18, H05, H06, H10]`
- **Commodity vs differentiated.** The *concept* is commodity; the *specific ontology* is the crux and is fully replicable because it is a data-modeling decision, not proprietary data. This is the single most important thing OpenValue must get right. `[Inferred — F§3.2]`
- **OSS opportunity.** A documented open schema (`use_case → { inputs, formulas via a safe expression language, time model } + outcomes + metrics + drivers + variants + properties + guardrails + evidence`), git-native in YAML/JSON, importable/exportable. Whoever's format becomes the interchange format owns the category's gravity. **This is the highest-leverage wedge. [Our design / Open-source extension — F§5 Wedge 1, H§2.3]**

### 2.5 Collaboration
- **Category norm.** Table stakes — Ecosystems CVA, Cuvama champion-ready cases, Symbe co-creation all include buyer collaboration. `[Observed/Public — F§3.10]`
- **Observed the reference platform mechanics (replicable design, not a moat).** External collaborators (champions) edit/comment without accounts, email-verified, Editor/Commenter roles. A **Customer Survey** auto-generated at builder step 2 from active-scenario inputs; respondents fill only fields they are confident in; comments travel with responses; a **review gate** (responses are not auto-applied, each is reviewed and accepted-with-attribution or dismissed); **input locking** hides sensitive assumptions; **attribution** recorded to input history. Two-tier RBAC (Admin / User) plus an accountless external class. `[Observed/Public — F15, B20, B21, B36]`
- **Commodity vs differentiated.** Commodity feature; the review-gate + attribution + input-locking combination is a solid, replicable design worth mirroring in original form. `[Inferred — F§3.10]`
- **OSS opportunity.** Moderate build (auth, external-share links, permissions). No data moat. CE-appropriate; a self-hosted deployment turns "champion data never leaves your infra" into a selling point. **[Our design]**

### 2.6 AI / agent support
- **Category norm.** NL business-case drafting and NL analytics are becoming standard. The reference platform leads on breadth; Cuvama and Symbe have AI-assist; Ecosystems is more consultant-led. `[Observed/Public — F matrix]`
- **Observed the reference platform mechanics.** An **AI Value Engineer** builds/edits a business case via chat through a four-step approval-card loop (plan → approve/reject → apply, with undo), grounded in the framework's fixed formulas rather than free-form LLM output. A **Value Analytics Agent** turns an NL question into a query, a chart, and an explanation. An **Input Scout** auto-researches public data, confidence-scored, auto-applying at a threshold with source attribution. `[Observed/Public — F11, B13, B25, B33, H16]`
- **Commodity vs differentiated.** The agentic-edit mechanism and NL-BI layer are commodity (every tool ships one now). The differentiation is *grounding*: edits constrained to a fixed formula schema, and domain-narrowed queries over a value model. That is a schema advantage, not an AI-engine advantage. `[Inferred — F§3.1, F§3.5, F§3.6]`
- **OSS opportunity.** This is a native OSS strength. Build agents over the open MCP tool surface, model-agnostic (bring-your-own-key, runnable against a local/on-prem model). The approval-card structured-edit loop is replicable in original form. **[Open-source extension — H§3 v1, H§4.3]**

### 2.7 Integrations
- **Category norm.** CRM integration is universal and expected. Warehouse, call-recording, CMS, messaging, and workflow connectors vary. `[Observed/Public — F matrix, B§6]`
- **Observed the reference platform surface.** Salesforce (bidirectional; create business case from an Opportunity, push totals back) and HubSpot; call recording from six platforms into Deal Context; Snowflake/BigQuery warehouse in and out; plus Seismic, Slack, and n8n connectors. `[Observed/Public — B34, B35, B14, F18]`
- **Commodity vs differentiated.** CRM/messaging/CMS connectors are commodity connective tissue and a grind competitors have a head start on. The **warehouse half is the differentiated one** (see 2.8). `[Inferred — F§3.11]`
- **OSS opportunity.** A connector-plugin interface so the core stays lean; each connector an independent package. Integrate with proposal/CPQ and revenue-intelligence rather than rebuild them. **[Our design — H§4.2, F§5]**

### 2.8 Extensibility (the OSS-native dimension)
- **Category norm.** Effectively absent. Every competitor is closed SaaS: the formula engine, value-graph schema, and calculation semantics are not inspectable or forkable. The reference platform exposes a hosted MCP server (~20 tools) and a Bring-Your-Own-MCP hook, but the core domain model and formula engine are closed. `[Observed/Public — F§3.12, H§1.2, H11, H12]`
- **Warehouse-fed continuous value (the reference platform's strongest genuine technical differentiator, alongside MCP).** Connects Snowflake (user + private key) and BigQuery (service-account JSON), expecting a warehouse view shaped **one row per (account, metric, period)** with account/metric/value/timestamp columns, FLOAT64, hourly/daily sync, credentials encrypted at rest, feeding live actuals into realization. Turns "promised value" into "verified value from the customer's own telemetry." `[Observed/Public — F18, B35, H14]`
- **Agent / MCP interoperability (the reference platform's clearest first-mover edge).** Hosted MCP server, OAuth2 + PKCE, per-user auth (not shared keys), every action logged under the user, ~20 tools across discovery/analysis, content creation, editing, and collaboration/export; clients include Claude, Glean, Dust, n8n; BYOM lets orgs plug external MCP servers into the agents. No other value-selling vendor exposes a documented MCP surface in public evidence. `[Observed/Public / Inferred (none found for rivals) — F16, F17, H11, H12]`
- **Commodity vs differentiated.** Extensibility is where the whole category is weak and where OSS has a structural home advantage. Both the MCP surface and the warehouse loop are the differentiators most aligned with an open build. `[Inferred — F§3.12, F§3.4]`
- **OSS opportunity (the two strongest wedges).**
 - **MCP-server-first architecture:** every operation an MCP tool from day one, OpenValue as both MCP server and BYOM client, open and forkable tool schemas, with self-hosted-OAuth and local/no-auth modes for air-gapped deployments. **[Open-source extension — F§5 Wedge 2, H§4.3]**
 - **Warehouse-native realization loop:** a documented `(account, metric, period)` view contract plus a dbt package and Snowflake/BigQuery/Postgres/DuckDB connectors that run *inside the customer's infra*. "Your revenue and usage data never leave your warehouse" is a message SaaS incumbents structurally cannot match. **[Open-source extension — F§5 Wedge 3, H§3 v2]**
 - **Framework-as-code:** frameworks serialize to versionable YAML/JSON, editable in an IDE, diffable in Git. No observable the reference platform analog. **[Open-source extension — H§2.3, H§6]**

### 2.9 OSS opportunity summary by category
| Adjacent category | OpenValue stance | Rationale |
|---|---|---|
| Value-selling platforms (A) | Compete on openness + agent-native + self-host, **not breadth** | Leaders match the reference platform on breadth; none are open `[Inferred — F§5]` |
| Proposal / CPQ (B) | **Integrate**, don't rebuild — consume commercial terms via MCP | Owns pricing, not ROI narrative `[Inferred — F§5]` |
| Revenue intelligence (C) | **Consume** as input (transcripts/signals), never compete | Upstream data supplier `[Inferred — F§5]` |
| CS / value realization (D) | Warehouse-fed realization loop is the **wedge into their turf** | Data gravity favors self-host `[Inferred — F§5]` |
| BI / analytics (E) | Ship the schema + open-BI (Metabase/Superset) packs; don't build a BI engine | NL-BI is commodity `[Inferred — F§5]` |
| CRM-native (F) | Be the value-object layer CRMs lack; sync bidirectionally | CRM has no ROI/realization object `[Inferred — F§5]` |
| Spreadsheets (G) | Win with collaboration + compounding + **zero lock-in** | The real incumbent by usage `[Observed/Public — F09, F§5]` |

---

## 3. Feature comparison matrix

Legend: ● full/native, ◐ partial or module, ○ absent/weak, ? unknown. Competitor cells are `[Inferred]` from public sites unless noted; the reference platform cells are `[Observed/Public]` from docs. The OpenValue column is a **[design target]** (CE = Community Edition open core, EE = commercial edition, v1/v2 = roadmap phase), not a shipped state.

| Capability | the reference platform | Ecosystems | Cuvama | Symbe | Mediafly | DecisionLink | Gong/Clari | Gainsight | Spreadsheets | OpenValue (target) |
|---|---|---|---|---|---|---|---|---|---|---|
| Pre-sale value estimation / business case | ● | ● | ● | ● | ◐ | ● | ○ | ○ | ◐ | ● CE |
| Structured discovery → value-driver linkage | ◐ | ● | ● | ○ | ◐ | ◐ | ◐ | ○ | ○ | ◐ v1 |
| Reusable value framework (use case → outcome → metric → $) | ● | ● | ◐ | ○ | ◐ | ◐ | ○ | ○ | ○ | ● CE |
| ROI guardrails / methodology enforcement | ● | ◐ | ◐ | ○ | ○ | ◐ | ○ | ○ | ○ | ● CE |
| Customer collaboration / co-authoring | ● | ● | ● | ● | ◐ | ◐ | ○ | ◐ | ○ | ◐ v1 |
| Post-sale value realization (promised vs delivered) | ● | ● | ● | ○ | ◐ | ○ | ○ | ◐ | ○ | ● CE |
| Continuous verified value from product/warehouse data | ● | ◐ | ○ | ○ | ○ | ○ | ○ | ◐ | ○ | ● EE / v2 |
| Cross-deal value analytics / value-story performance | ● | ◐ | ◐ | ○ | ◐ | ○ | ◐ | ◐ | ○ | ◐ EE / v2 |
| Evidence / proof-point reuse library | ● | ● | ◐ | ○ | ◐ | ◐ | ○ | ○ | ○ | ● CE |
| Benchmark data library | ◐ | ● (IDC) | ◐ | ○ | ◐ | ◐ | ○ | ○ | ○ | ◐ pluggable/open |
| AI-assisted value engineering (agentic edits) | ● | ◐ | ◐ | ◐ | ○ | ○ | ◐ | ○ | ○ | ◐ v1 (BYO-model) |
| Rep self-service (no VE specialist needed) | ● | ◐ | ● | ● | ◐ | ◐ | n/a | n/a | ◐ | ◐ (UX work) |
| CRM integration | ● | ● | ● | ● | ● | ● | ● | ● | ○ | ◐ v1 (plugin) |
| Data-warehouse integration (Snowflake/BigQuery) | ● | ? | ○ | ○ | ○ | ○ | ◐ | ◐ | ○ | ● EE (+Postgres/DuckDB) |
| Agent / MCP interoperability (server + BYOM) | ● | ○ | ○ | ○ | ○ | ○ | ○ | ○ | ○ | ● CE (server) / EE (BYOM) |
| Framework-as-code (Git-versionable) | ○ | ○ | ○ | ○ | ○ | ○ | ○ | ○ | ◐ (native) | ● CE **[Our design]** |
| Governance / per-user auditability | ● | ◐ | ◐ | ◐ | ◐ | ◐ | ● | ● | ○ | ◐ CE / EE (audit) |
| Slide/deck export | ● | ● | ● | ● | ● | ● | ○ | ○ | ◐ | ◐ CE (HTML/PDF), plugin (PPTX) |
| Self-hosting / data residency | ○ | ○ | ○ | ○ | ○ | ○ | ○ | ○ | ◐ (local file) | ● CE **[Our design]** |
| Open source | ○ | ○ | ○ | ○ | ○ | ○ | ○ | ○ | n/a | ● CE **[Our design]** |
| Transparent / self-serve pricing | ◐? | ○ | ● | ● | ○ | ○ | ○ | ○ | ● | ● ($0 core) |

**How to read this.** the reference platform is broad but uniquely ahead on only two observed rows: **agent/MCP interoperability** and **warehouse-fed continuous realization**. Ecosystems matches or beats it on lifecycle breadth, benchmarks, and collaboration maturity; Cuvama matches it on AI-native + realization. The "full lifecycle" story is real but not exclusive. `[Inferred — F§2]` The three rows no proprietary competitor fills — **framework-as-code, self-hosting/data-residency, and open source** — are exactly where OpenValue's structural advantage sits. **[Our design — H§1.2]**

---

## 4. What is commodity vs what is differentiated (category-level read)

- **Commodity (replicable, no moat):** business-case generation, agentic structured-edit loops, NL analytics, evidence/proof-point attachment, rep self-service posture, CRM/messaging/CMS connectors, slide export, basic collaboration. Everyone has or can build these. `[Inferred — F§3.1, F§3.5, F§3.6, F§3.8, F§3.9, F§3.11]`
- **Differentiated execution (nicer mechanism, still replicable):** the reuse-the-pre-sale-model-as-realization-baseline mechanic; the review-gate + attribution + input-locking collaboration design; formula-grounded agent edits. Worth mirroring in original form; not defensible alone. `[Inferred — F§3.2, F§3.3, F§3.10]`
- **Genuinely differentiated in the category:** the warehouse-fed continuous-realization loop and the MCP/agent surface — the reference platform's two real technical edges, and the two most aligned with an open build. `[Inferred — F§3.4, F§3.12]`
- **The one true data moat, and it is not the reference platform's:** proprietary/pooled benchmark data (Ecosystems' IDC edge). OpenValue should not fight here; it should make benchmarks pluggable and neutral. `[Inferred — F§3.7, F§4]`

The full differentiator-by-differentiator analysis, moat ranking, and OSS-replication difficulty live in the companion document, `docs/differentiators-and-moat.md`.

---

## 5. Sources

Synthesized from the OpenValue research evidence ledgers (public sources only, `captured_at = 2026-07-02`):
- the internal research corpus — competition & differentiation (primary; ledger F01–F22)
- the internal research corpus — product & workflow map (ledger B01–B38)
- the internal research corpus — OSS strategy & CE/EE boundary (ledger H01–H20)

Confidence and evidence tags above are carried forward from those ledgers. Competitor characterizations drawn from vendor marketing (including the reference platform's own compare pages) are self-serving and tagged accordingly; where a competitor could be characterized independently from its own site, that is noted. Load-bearing unknowns: the exact cross-deal metrics the reference platform's analytics expose `[Unknown]`; whether the reference platform pools anonymized cross-customer benchmarks `[Unknown]`; the DecisionLink stall claim `[Inferred, 0.6]`; Ecosystems' warehouse depth `[Inferred]`; and whether any rival exposes an MCP surface `[Inferred, likely none, 0.6]`.
