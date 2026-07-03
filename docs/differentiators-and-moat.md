# OpenValue — Differentiators & Moat Analysis

Clean-room analysis of what actually defends a winner in the Value Intelligence category, and where an original open-source build (**OpenValue**) can win. Grounded only in *public* research on the reference platform and named competitors, synthesized from the internal research corpus (primary), the internal research corpus, and the internal research corpus.

**Evidence discipline.** Every restated claim keeps its tag: `[Observed/Public]`, `[Inferred]`, `[Assumption]`, `[Unknown]`, with confidence carried forward. Anything OpenValue would build beyond observed the reference platform behavior is labeled **[Our design]** or **[Open-source extension]**. Competitor claims from vendor marketing are self-serving and tagged as such. No proprietary text, UI, or brand is reproduced. Concrete mechanisms only. `captured_at = 2026-07-02`.

**Frame.** For each differentiator: observed vs inferred, the evidence, OSS replication difficulty, minimum viable version (MVP) vs ambitious version, and whether a data advantage or network effect is required. Then a ranked moat analysis and a commodity-vs-differentiated verdict.

---

## 1. Differentiator-by-differentiator analysis

### 1.1 Pre-sale value estimation (business-case generation)
- **Observed vs inferred:** `[Observed/Public — F11, B13]`. Ingests scenarios, use cases, investments, timelines, commercial terms; an NL chat produces edits via a four-step approval-card workflow (plan → approve/reject → apply, with undo). Grounds outputs in the value framework's formulas rather than free-form LLM output.
- **Commodity or differentiated?** Commodity capability, differentiated execution. Every competitor does business cases; the approval-card agentic-edit loop grounded in fixed formulas is a nicer mechanism, not a moat. `[Inferred — F§3.1]`
- **OSS replication difficulty:** Easy-to-moderate. A schema (use case → inputs → formula → time model) + an LLM emitting structured edit proposals against that schema + a diff/approve UI. No proprietary data needed. `[Inferred — F§3.1]`
- **Minimum viable version:** A markdown/JSON value-model spec + a form-based ROI builder + LLM "suggest inputs from a call transcript" with human approval. **[Our design — H§2.1]**
- **Ambitious version:** Agent proposes a full business case from a CRM opportunity + transcript, each edit an approvable structured action, fully replayable, running against a local/on-prem model. **[Open-source extension — H§3 v1]**
- **Data advantage / network effect needed?** No. Table stakes.

### 1.2 Reusable value framework (the data model) — the crux
- **Observed vs inferred:** `[Observed/Public — F12, B07, H05]`. Core schema: **Use Case** = narrative layer + calculation engine (inputs, formulas, time-based accrual) + supporting content. Separation of concerns: sellers customize inputs but cannot change the underlying formulas or content. **Variants** = scenario/persona/industry versions. **Properties** = tags (industry, persona, product line, value category: cost reduction / revenue growth / risk mitigation). **Global Inputs** propagate across use cases. **ROI guardrails** bound calculations. Non-monetary calculations supported.
- **Commodity or differentiated?** The *concept* is commodity (Ecosystems' Value Content Library, Cuvama's value drivers do the same). The *specific ontology* is the crux — the single most important thing to get right — and it is fully replicable because it is a data-modeling decision, not proprietary data. `[Inferred — F§3.2]`
- **OSS replication difficulty:** Moderate. The hard part is *designing* a clean, extensible schema (use case / outcome / metric / driver / formula / variant / property / guardrail) that is CRM- and warehouse-mappable. Design-hard, code-easy. `[Inferred — F§3.2]`
- **Minimum viable version:** A documented open schema (YAML/JSON) + a library of use cases as versioned files in a repo. Formulas as a small safe expression language. **[Our design — H§2.1A]**
- **Ambitious version:** A community-governed "value model" open standard that others (including rival vendors) adopt; import/export interop; git-native versioning of value IP. **[Open-source extension — F§5 Wedge 1]**
- **Data advantage / network effect?** **Yes — a network effect on the *schema standard*, not on proprietary data.** Whoever's format becomes the interchange format wins the category's gravity. This is the network-effect play OSS can actually win. `[Inferred — F§3.2, F§4.2]`

### 1.3 Post-sale value realization (promised vs delivered)
- **Observed vs inferred:** `[Observed/Public — F13, B26, H09]`. Mechanism: a **Value Realization Scenario** inside the original business case copies the calculations but runs on its own contract dates. **Monthly time-series inputs** carry forward until changed. Percentage-based pre-sale calcs optionally convert to absolute measurable metrics. **Milestones** annotate the curve. A **Value Summary** dashboard shows realized-benefit-to-date, per-use-case breakdown, benefit-over-time, and an overlay vs the estimate curve.
- **Commodity or differentiated?** Genuinely differentiated *in combination* — most business-case tools stop at close. Ecosystems, Cuvama, and Gainsight all touch this, but the specific mechanic of reusing the pre-sale calculation as the realization baseline is the actual differentiator vs proposal tools. `[Inferred — F§3.3]`
- **OSS replication difficulty:** Moderate. The elegance is that realization *reuses the pre-sale model* (same schema, new time-series inputs). If OpenValue's schema is built for this from day one, realization is nearly free. `[Inferred — F§3.3]`
- **Minimum viable version:** Same use-case model + a monthly-actuals table per metric + a chart of actual vs projected. **[Our design — H§2.1D]**
- **Ambitious version:** Auto-pull actuals from the warehouse; auto-generate a QBR "value delivered" deck; renewal-readiness scoring. **[Open-source extension — H§3 v2]**
- **Data advantage / network effect?** No proprietary data, but it requires the customer's own product/usage data flowing in (see 1.4).

### 1.4 Continuous verified value from product data (the warehouse loop)
- **Observed vs inferred:** `[Observed/Public — F18, B35, H14]`. Connects **Snowflake** (user + private key) and **BigQuery** (service-account JSON). Expects a warehouse view shaped **one row per (account, metric, period)** with account/metric/value/timestamp columns, FLOAT64, hourly/daily sync, credentials encrypted at rest. Feeds live actuals into realization tracking.
- **Commodity or differentiated?** One of the reference platform's two strongest genuine technical differentiators (with MCP). Turning "promised value" into "verified value from the customer's own telemetry" closes a loop spreadsheets and proposal tools cannot. Ecosystems/Cuvama are weaker here per public evidence. `[Inferred — F§3.4]`
- **OSS replication difficulty:** Moderate-to-hard operationally, easy conceptually. Warehouse connectors (Snowflake/BigQuery/Postgres/dbt) are well-trodden; the value-add is the standardized `(account, metric, period)` contract mapping warehouse rows to value-model metrics. `[Inferred — F§3.4]`
- **Minimum viable version:** A documented SQL view contract + a scheduled sync into a metrics table + a join to the value model. **[Our design — H§2.1D]**
- **Ambitious version:** A dbt package that emits the value-metric view; reverse-ETL back to CRM; anomaly detection on realized-vs-projected drift; support for Postgres/DuckDB/Parquet so a self-hoster is not forced onto a cloud warehouse. **[Open-source extension — H§3 v2]**
- **Data advantage / network effect?** No network effect, but a real **data-gravity advantage**: whoever sits closest to the warehouse owns the realization loop. **Self-hosted OSS has a structural edge** — "your revenue and usage data never leave your warehouse" is a message SaaS structurally cannot match. `[Inferred — F§3.4, H§1.2]`

### 1.5 Value-story performance analytics (cross-deal)
- **Observed vs inferred:** `[Observed/Public feature / Unknown specifics — F14, B33]`. **Configurable tiles → views (tabs)** dashboards + a **Value Analytics Agent**: NL question → the agent runs the queries, builds the chart, and explains the result. Docs do *not* enumerate which cross-deal metrics/benchmarks exist. `[Unknown on the metric catalog]`
- **Commodity or differentiated?** The NL-analytics layer is commodity (every BI tool ships one). The differentiation is *what* is measured (which value drivers win deals, which use cases correlate with close, value delivered as a board metric) — a domain-schema advantage, not an analytics-engine advantage. `[Inferred — F§3.5]`
- **OSS replication difficulty:** Easy. Any OSS BI (Metabase/Superset) over the value schema plus an LLM text-to-SQL layer. `[Inferred — F§3.5]`
- **Minimum viable version:** Ship the value schema with a Metabase/Superset dashboard pack. **[Our design — F§5]**
- **Ambitious version:** A "which value drivers predict win rate" model across the org's deals. **[Open-source extension — H§3 v2]**
- **Data advantage / network effect?** Weak within one org. A **cross-customer anonymized benchmark** would create a real network effect — but that is exactly what a self-hosted OSS model cannot easily pool. **This is a place a SaaS incumbent could out-moat OSS.** `[Inferred — F§3.5, F§3.7]`

### 1.6 AI-assisted value engineering
- Same mechanism as 1.1: an agentic structured-edit loop with approval cards. `[Observed/Public — F11]`. Commodity mechanism, replicable, no data moat. OSS advantage: model-agnostic / local-model execution for air-gapped buyers. **[Open-source extension — H§3 v1]**

### 1.7 Benchmarks / benchmark data library — the one real data moat
- **Observed vs inferred:** `[Observed/Public (competitor side) — F19]`. Ecosystems partners with **IDC** for benchmark libraries. The reference platform references a "benchmark data library" but specifics are `[Unknown]`.
- **Commodity or differentiated?** This is the one place a **genuine data moat** exists in the category, and it is either *licensed/proprietary* (IDC) or *pooled from customers*. Neither is easy for OSS. `[Inferred — F§3.7]`
- **OSS replication difficulty:** Hard for proprietary benchmarks; easy for open/public benchmarks. `[Inferred — F§3.7]`
- **Minimum viable version:** Ship *open* benchmark packs (public financial ratios, published industry stats) and let orgs supply private ones. **[Our design — F§5 Wedge 4]**
- **Ambitious version:** A community-contributed library of open benchmark packs by industry — turning the incumbents' proprietary moat into a commoditized, forkable layer. **[Open-source extension — F§5 Wedge 4]**
- **Data advantage / network effect?** **Yes — the strongest true moat in the space, and where OSS is structurally weakest.** OpenValue should not try to win here; it should make benchmarks pluggable and neutral (dissolve the moat rather than fight it). `[Inferred — F§3.7, F§4.1]`

### 1.8 Evidence / proof-point reuse
- **Observed vs inferred:** `[Observed/Public — F§3.8, B07]`. Supporting content (customer examples, industry statistics, notes) attaches to use cases and travels into business cases; survey attribution recorded to input history.
- **Commodity or differentiated?** Commodity feature, valuable in aggregate. `[Inferred — F§3.8]`
- **OSS replication difficulty:** Easy. Attach evidence objects (source, stat, quote, link) to use cases/metrics.
- **MVP → ambitious:** Evidence-attachment model on the schema → community-shared, sourced evidence packs. **[Our design]**
- **Data advantage / network effect?** No.

### 1.9 Rep self-service
- **Observed vs inferred:** `[Observed/Public claim / Inferred it is real — F21]`. The reference platform repeats "for reps, not just VE teams" across every compare page. This is a *product-design posture* (opinionated defaults, guardrails so reps cannot break methodology), not a discrete feature. Cuvama and Symbe make the same claim; Ecosystems is positioned VE-team-heavy.
- **Commodity or differentiated?** Neither — it is UX + guardrails. `[Inferred — F§3.9]`
- **OSS replication difficulty:** Easy in principle, hard in practice (good UX is the actual work). No moat.
- **MVP → ambitious:** Guardrail-constrained input editing with fixed formulas → polished non-technical builder UI.
- **Data advantage / network effect?** No.

### 1.10 Customer collaboration
- **Observed vs inferred:** `[Observed/Public — F15, B20, B21]`. A **Customer Survey** auto-generated at builder step 2 from active-scenario inputs; respondents fill only fields they are confident in; comments travel with responses; a **review gate** (responses are not auto-applied, each is reviewed); **input locking** hides sensitive assumptions; **attribution** recorded to input history. Plus accountless email-verified external Editor/Commenter collaborators.
- **Commodity or differentiated?** Collaboration is table stakes (Ecosystems CVA, Cuvama champion-ready cases, Symbe co-creation all have it). The review-gate + attribution + input-locking combination is a solid, replicable design. `[Inferred — F§3.10]`
- **OSS replication difficulty:** Moderate (needs auth, external-share links, permissions). `[Inferred — F§3.10]`
- **MVP → ambitious:** Read-only shareable link + basic comment/survey with a review gate → full accountless co-authoring with input locking and attribution history. **[Our design — H§2.1C]**
- **Data advantage / network effect?** No. (OSS/self-host adds "champion data never leaves your infra" as a selling point.)

### 1.11 CRM + warehouse integration
- **Observed vs inferred:** `[Observed/Public — B34, F18]`. Salesforce (create business case from an Opportunity, push `OpenValue_Business_Case__c` back), HubSpot, plus Snowflake/BigQuery. Universally expected connective tissue; the warehouse half is the differentiated one (see 1.4).
- **Commodity or differentiated?** CRM is commodity; warehouse is differentiated. `[Inferred — F§3.11]`
- **OSS replication difficulty:** Moderate (each connector is work). No moat, but breadth is a grind competitors have a head start on. `[Inferred — F§3.11]`
- **MVP → ambitious:** A connector-plugin interface + one CRM (HubSpot or Salesforce) create-from-opportunity → full connector catalog as independent packages. **[Our design — H§4.2]**
- **Data advantage / network effect?** No.

### 1.12 Agent / MCP interoperability — the clearest first-mover edge
- **Observed vs inferred:** `[Observed/Public — F16, F17, H11, H12]`. Hosted MCP server, OAuth2 + PKCE, per-user auth (not shared keys), every action logged under the user. ~20 tools across discovery/analysis, content creation, editing, and collaboration/export. Clients: Claude, Glean, Dust, n8n, any MCP client. **BYOM** lets orgs plug external MCP servers into the agents. No other value-selling vendor exposes a documented MCP surface in public evidence. `[Inferred — none found for rivals]`
- **Commodity or differentiated?** the reference platform's clearest first-mover differentiator, and the one most aligned with an OSS build's native strengths (agents + self-hosting). `[Inferred — F§3.12]`
- **OSS replication difficulty:** Easy-to-moderate — and this is the wedge. An MCP-server-first value platform (every operation a tool, every value model addressable by any agent) is the natural open answer. `[Inferred — F§3.12]`
- **Minimum viable version:** An MCP server exposing read/query tools over the value model + a few write tools with approval. **[Open-source extension — F§5 Wedge 2, H§4.3]**
- **Ambitious version:** Bidirectional — OpenValue as MCP server *and* MCP client (BYOM), the value model both queryable by external agents and enrichable from them; open, forkable tool schemas; self-hosted-OAuth and local/no-auth modes for air-gapped deployments. **[Open-source extension — H§4.3]**
- **Data advantage / network effect?** No data moat, but a **standards/ecosystem network effect**: if OpenValue's MCP tool shapes + value schema become the de-facto open interface, that is the durable win. This is a moat OSS can actually build. `[Inferred — F§3.12, F§4.4]`

### 1.13 Governance / auditability
- **Observed vs inferred:** `[Observed/Public — F16, B36]`. Per-user OAuth, actions logged under the user, admin-gated MCP config, credentials encrypted at rest, SSO/SCIM/MFA documented; two-tier RBAC (Admin/User). Audit logging not explicitly documented `[Unknown]`.
- **Commodity or differentiated?** Commodity enterprise-security surface; expected, not differentiating. `[Inferred — F§3.13]`
- **OSS replication difficulty:** Easy-moderate (standard auth stacks). **Self-hosted OSS turns this into a selling point** (data never leaves your infra). `[Inferred — F§3.13]`
- **MVP → ambitious:** Local/no-auth + self-hosted OAuth for single-tenant (CE) → SSO/SAML/SCIM, audit logs, role hierarchies, org-wide policy (EE). **[Our design — H§5]**
- **Data advantage / network effect?** No.

### 1.14 Framework-as-code (OpenValue-native, no the reference platform analog)
- **Observed vs inferred:** `[Assumption / Open-source extension — H§2.3, H20]`. No observable the reference platform "framework-as-code" surface; the closed engine is the opposite. This is an OpenValue design bet, not observed behavior.
- **Commodity or differentiated?** Differentiated by construction — a capability the entire closed-SaaS category structurally cannot offer. `[Inferred]`
- **OSS replication difficulty:** Moderate (schema serialization + validation + round-tripping); trivial for a competitor to *copy the idea* but not to retrofit onto a closed product without opening it.
- **Minimum viable version:** Frameworks serialize to versionable YAML/JSON, editable in an IDE, diffable in Git. **[Open-source extension — H§2.3]**
- **Ambitious version:** Calc packs as versioned dependencies; frameworks diffable across quarters; a `create-openvalue-plugin` scaffold for connectors, calc packs, and exporters. **[Open-source extension — H§4, H§6]**
- **Data advantage / network effect?** Reinforces the schema-standard network effect (1.2): git-native, portable frameworks make OpenValue's format the natural interchange substrate.

---

## 2. Moat analysis (ranked by durability)

What actually defends a winner — the reference platform, an incumbent, or OpenValue — ranked strongest to weakest. `[Inferred throughout — F§4]`

1. **Proprietary / pooled benchmark data (strongest — and NOT the reference platform's; it is Ecosystems' IDC edge).** A cross-customer, anonymized "what value drivers win deals / typical realized ROI by industry" dataset is a real network-effect moat: it compounds with customers and cannot be cloned. **OSS is structurally weak here** because self-hosted deployments do not pool data. OpenValue's answer is not to compete but to *dissolve* it — pluggable, neutral, community-contributed open benchmark packs (§1.7). `[Inferred — F§4.1]`
2. **The value-model schema as an interchange standard.** Whoever's ontology becomes the format CRMs, warehouses, and agents read/write owns the category's gravity. **This is winnable by OSS and is the single best moat OpenValue can pursue.** No incumbent has open-standardized theirs. `[Inferred — F§4.2, §1.2]`
3. **Warehouse data gravity / realization loop.** Sitting next to the customer's product data to verify value continuously; sticky once wired in. **OSS/self-hosted has a structural advantage** (security/residency). `[Inferred — F§4.3, §1.4]`
4. **Agent / MCP ecosystem position.** First-mover, standards-shaped. Winnable by OSS; the reference platform currently leads. `[Inferred — F§4.4, §1.12]`
5. **Switching cost of accumulated value IP.** Once an org's use-case library + historical business cases + realization history live in the tool, leaving is painful — but this is per-customer, not a network effect. **OSS neutralizes it as a competitive weapon**: portable, exportable, git-tracked IP is a *feature*, not a lock-in. `[Observed/Public — data-export exists; Inferred — F§4.5]`
6. **UX / rep-adoption polish.** Not a moat, a treadmill. Everyone claims it. `[Inferred — F§4.6]`
7. **Brand / logos / funding.** Not defensible against a credible open build over time. `[Inferred — F§4.7]`

**Net.** A proprietary winner's *defensible* edges are the schema, the MCP surface, and the warehouse-fed realization loop. Its *undefended flank* is that none of these are open, and the category's true data moat (benchmarks) belongs to Ecosystems, not the reference platform. That gap — open schema + open agent surface + self-hosted data loop, wrapped around a benchmark layer that is neutral rather than owned — is precisely what OpenValue exploits. `[Inferred — F§4, F§5]`

### 2.1 Which moats OSS can build vs cannot
| Moat | Durability | Can OSS build it? |
|---|---|---|
| Pooled/proprietary benchmark data | Strongest | **No** — dissolve it instead (neutral, pluggable, open packs) |
| Value-model schema as interchange standard | High | **Yes — the primary OpenValue moat** |
| Warehouse data gravity / realization loop | High | **Yes — with a structural self-host advantage** |
| Agent / MCP ecosystem position | Medium-high | **Yes — standards/ecosystem network effect** |
| Accumulated value-IP switching cost | Medium (per-customer) | Inverts — OSS makes portability a feature |
| UX polish, brand, funding | Low | Not a moat for anyone |

---

## 3. Commodity vs differentiated — the verdict

**Commodity (replicable, no moat — build competently, do not over-invest):**
business-case generation, agentic structured-edit loops, NL analytics, evidence/proof-point reuse, rep self-service posture, CRM/messaging/CMS connectors, slide export, basic collaboration, standard enterprise auth. `[Inferred — F§3.1, F§3.5, F§3.6, F§3.8–3.11, F§3.13]`

**Differentiated execution (nicer mechanism, still replicable — mirror in original form):**
the reuse-the-pre-sale-model-as-realization-baseline mechanic; the review-gate + attribution + input-locking collaboration design; formula-grounded agent edits. `[Inferred — F§3.2, F§3.3, F§3.10]`

**Genuinely differentiated (the real technical edges — and OSS-aligned):**
the warehouse-fed continuous-realization loop and the MCP/agent surface. `[Inferred — F§3.4, F§3.12]`

**The one true data moat (do not fight it):**
proprietary/pooled benchmark data — Ecosystems' IDC edge, structurally hostile to OSS. `[Inferred — F§3.7]`

**OpenValue-native and category-impossible (the structural wedge):**
open source, self-hosting/data-residency, and framework-as-code — three capabilities no closed-SaaS competitor can offer without opening their product. **[Our design — H§1.2, §1.14]**

---

## 4. What OpenValue should pursue, and explicitly should not

**Pursue (ranked by leverage, from F§5 wedges):**
1. **Open value-model schema as a standard** — the highest-leverage, network-effect play OSS can actually win (§1.2, moat #2). **[Our design]**
2. **MCP-server-first architecture** — answers the reference platform's clearest differentiator with OSS's home advantage (§1.12, moat #4). **[Open-source extension]**
3. **Warehouse-native realization loop that runs inside the customer's infra** — a security/residency message SaaS cannot match (§1.4, moat #3). **[Open-source extension]**
4. **Pluggable, neutral benchmarks** — dissolve the incumbents' one real data moat rather than fight it (§1.7, moat #1). **[Our design]**
5. **Portable value IP as a feature** — git-tracked frameworks and business cases, full history, no lock-in — attacks the switching-cost moat directly (§1.14, moat #5). **[Open-source extension]**

**Explicitly do NOT chase** `[Inferred — F§5]`:
- Enterprise VE-consultant white-glove services (Ecosystems' game).
- Licensed benchmark data or a pooled cross-customer dataset (the moat OSS structurally cannot build).
- Feature-breadth parity across all seven adjacent categories.

The thesis in one line: OpenValue wins not by matching feature breadth but by being the **open, agent-native, self-hostable value-model standard that sits next to the customer's own data.** `[Inferred — F§5, H§1.5]`

---

## 5. Sources

Synthesized from the OpenValue research evidence ledgers (public sources only, `captured_at = 2026-07-02`):
- the internal research corpus — differentiation, moat, OSS wedges (primary; ledger F01–F22, §3–§5)
- the internal research corpus — mechanism detail behind each differentiator (ledger B01–B38)
- the internal research corpus — MVP/roadmap phasing, CE/EE boundary, framework-as-code (ledger H01–H20)

Load-bearing unknowns (confidence < 0.55, not decision-critical): whether the reference platform pools anonymized cross-customer benchmarks (hypothesis: mostly static/per-org, i.e. no strong data moat yet) `[Unknown]`; the specific cross-deal metrics its analytics expose `[Unknown]`; Ecosystems' warehouse-integration depth `[Inferred]`; whether any rival exposes an MCP surface `[Inferred, likely none, 0.6]`; the DecisionLink stall claim `[Inferred, 0.6]`.
