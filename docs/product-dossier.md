# OpenValue — Product Intelligence Dossier

**Status:** Canonical synthesis of Agents A–H. Single source of truth for the OpenValue program.
**Purpose:** Let a product + design + engineering team understand the target product category and OpenValue's clean-room design without visiting the reference platform.
**Clean-room discipline:** All the reference platform references are observations of a competitor's *public* documentation (`the reference platform` fetched as `.md`, marketing pages, review sites). The app itself (`the reference platform`) is login-gated and was never accessed. No the reference platform code, proprietary copy, brand, or UI pixels are reproduced. Short quoted labels appear only as evidence. Everything OpenValue designs beyond observed behavior is labeled **[Our design]** or **[Open-source extension]**.
**Evidence tags:** `[Observed/Public]` = stated in a public source; `[Inferred]` = reasoned from evidence; `[Assumption]` = gap-fill; `[Unknown]` = blocked/unseen. Confidence carried where the source reports it.
**captured_at:** 2026-07-02 for all cited evidence.

---

## 1. Executive summary

The product category under study is a **value-selling / customer-value platform** that a competitor (the reference platform) markets under the coined banner **"Value Intelligence"** — positioned as *"the system of record for customer value"* and *"put a value team on every deal."* [Observed/Public — B01, H01] The mechanism underneath the marketing is concrete and consistent across ~60–99 documentation pages: a two-layer domain model with a strong **template-to-instance spine** and an **estimate-to-actual time spine**. [Observed/Public — D00]

The spine works like this. Admins/value engineers author a reusable **Value Framework** once — a library of **use cases**, each carrying a **calculation engine** (typed inputs → formulas → subtotals → totals with time-based accrual), tagged by **properties**, governed by **global inputs** and **ROI guardrails**. [Observed/Public — use-cases.md, B07/D02] A seller **instantiates** selected use cases per deal as a **business case**, grounded in that buyer's **deal context** (call transcripts, CRM data, AI account research), overriding inputs while formulas stay standardized. [Observed/Public — create-business-case.md, deal-context.md] After close, the *same* business case becomes a **value-realization scenario**: projected calculations are converted into time-series metrics, and monthly **measurements** (manual or warehouse-fed) record actuals against the preserved projection baseline. [Observed/Public — value-realization/introduction.md, converting-calculations.md] Every case (pre- and post-close) rolls up into cross-deal **analytics** and out to the customer's **data warehouse**. [Observed/Public — insights.md, data-export.md]

Three genuinely differentiated mechanisms emerged from the research, distinct from marketing claims: (1) **an MCP-first programmable surface** — the documented integration layer is a hosted Model Context Protocol server (~23 tools) plus "Bring Your Own MCP," not a REST API; no other value-selling vendor exposes this today [Observed/Public — mcp.md, ME03, F16]; (2) **a warehouse-fed continuous-realization loop** that turns "promised value" into "verified value from the customer's own telemetry" [Observed/Public — data-platforms/setup.md, F18]; (3) **the reuse of the pre-sale calculation as the post-sale realization baseline** (one input object, two modes), which makes estimate-vs-actual nearly free structurally [Observed/Public — measurements.md, converting-calculations.md, D07].

**OpenValue's thesis** is not "cheaper the reference platform." It is the open, self-hostable, agent-native answer to a category with **no open-source option** (confirmed negative result — no public GitHub footprint for the reference platform or any adjacent vendor) [Observed/Public — E30, F20, H04]. OpenValue wins on three axes a single-tenant proprietary SaaS structurally cannot match: **self-hosting/data residency** (the value graph never leaves the customer's boundary), **programmability** (open formula engine + framework-as-code + open MCP server), and **inspectability** (every formula is auditable source). [Our design / Open-source extension — H1.2] The single best moat available to OpenValue is making its **value-model schema an open interchange standard**, paired with an **MCP-server-first architecture** and a **self-hosted warehouse-native realization loop**. [Inferred — F4, F5]

---

## 2. Product category definition: is "Value Intelligence" distinct or a reframing?

**Position: "Value Intelligence" is a reframing/consolidation, not a genuinely new product category — but the consolidation is real and defensible as a product architecture.** [Inferred, ~0.7 — B01/B21]

The honest read of the evidence: the competitor bundles three previously separate jobs into one system of record — (a) **value selling / value engineering** (Ecosystems, DecisionLink, Cuvama, Mediafly Value360), (b) **business-case / proposal automation** (Symbe), and (c) **post-sale value realization / customer-success ROI** (touched by Gainsight, Cuvama, Ecosystems). [Observed/Public — /compare, F1] The "Value Intelligence" label is the marketing name for that bundle plus an AI-native, whole-org (not specialist-only) go-to-market. [Observed/Public — B21, H01]

Why it is a *reframing*, not a new category:
- Every constituent job predates the label. Ecosystems already ships pre-sale discovery, a value content library, and post-sale realization. Cuvama already links discovery to value drivers with realization tracking. [Observed/Public — F3, F5]
- The core data motif — "use case → outcomes → metrics → financial impact" — appears verbatim across the competitor's own product and docs pages and is the same conceptual chain value engineers have modeled in spreadsheets for years. [Observed/Public — A§10]

Why the consolidation is nonetheless *defensible as architecture* (and worth building):
- The **bridge** — the same business-case object carrying a deal from pre-sale projection through post-sale verified actuals with "no context loss" — is a real product decision that proposal tools and CS tools each only half-implement. [Observed/Public — B26, F13]
- The **whole-org posture** (reps self-serve, not just a bottlenecked VE team) is a design stance with teeth: opinionated guardrails let non-specialists produce CFO-defensible numbers. [Observed/Public — F9] Cuvama and Symbe make the same claim, so it is a category posture, not a unique feature. [Observed/Public — F21]

**For OpenValue:** adopt the *conceptual* consolidation (one object, full lifecycle) but do not treat "Value Intelligence" as a defensible trademark or a moat. The category is value selling; OpenValue's original angle is "the open value-model layer," positioned against spreadsheets (the true incumbent by usage) and against closed SaaS on openness. [Inferred — F5, H1.5]

---

## 3. Product thesis

**Category thesis (observed):** value selling stops being a bottlenecked specialist function when the value framework is authored once, instantiated per deal by anyone, and verified after close against real data — with a single object spanning the whole lifecycle. [Observed/Public — B01, B26]

**OpenValue thesis (our design):**
> The open-source value-intelligence layer. Model your value framework as code, generate CFO-ready business cases, and track realized value — self-hosted, MCP-native, and fully inspectable. [Our design — H1.5]

The three load-bearing beliefs:
1. **The value model is competitively sensitive first-party data** (pricing logic, win-rate analytics, customer ROI). It should be able to run in the customer's own VPC/on-prem and never leave their boundary. [Open-source extension — H1.2]
2. **Programmability beats feature breadth.** A stable, documented extension surface (formula plugins, connector plugins, MCP tools, framework-as-code) lets the community out-cover any single vendor. [Our design — H4]
3. **Trust is inspectability.** ROI guardrails and estimate-vs-actual math are a black box in proprietary tools; open source makes every number auditable. [Open-source extension — H1.2]

**Explicit non-goals:** do not chase enterprise VE-consultant white-glove services (Ecosystems' game), licensed IDC-grade benchmark data, or feature-parity across all seven adjacent categories. Win the schema standard + the agent surface + the self-hosted data loop. [Inferred — F5]

---

## 4. Persona map

Named/observed personas and their in-product role. The competitor names "six revenue functions" on its product page; roles recur throughout the docs. [Observed/Public — B02, B§2]

| Persona | Side | Role in the product | Evidence tag |
|---|---|---|---|
| **Account Executive (AE) / rep** | Internal | Primary daily user; creates business cases per opportunity, selects use cases, presents. The "value team on every deal" pitch targets AEs who previously waited for VE. | [Observed/Public — B01, create-business-case.md] |
| **Sales/Solution Engineer (SE)** | Internal | Maps product capabilities to quantified outcomes; co-owns calculations. | [Observed/Public — B02] |
| **Value Engineer (VE)** | Internal | Historically the bottleneck; likely author of the framework/use-case library. | [Observed/Public — /product, /compare] |
| **RevOps / Sales leadership** | Internal | Admins: manage users, integrations, billing, ROI guardrails, company context, analytics. | [Observed/Public — manage-users.md] |
| **Customer Success / Account Manager** | Internal | Drives post-sale realization; owns QBRs, renewals, expansion. "Account managers drive this process." | [Observed/Public — value-realization/introduction.md] |
| **Marketing** | Internal | Grounds messaging in verified value; consumes "which drivers resonate." | [Observed/Public — /product] |
| **Finance / RevOps (internal metric owner)** | Internal | Establishes "customer value generated" as a measurable metric. | [Observed/Public — /product] |
| **Champion** | External (buyer) | Co-builds/edits the case, answers the survey, reshares to committee. No account — email-verified accountless access. | [Observed/Public — sharing-and-collaboration.md, customer-survey.md] |
| **CFO / economic buyer** | External (buyer) | The audience the artifact is engineered for; evaluates ROI, payback, TCO. | [Observed/Public — getting-started/introduction.md] |
| **Buying committee / stakeholders** | External (buyer) | Receive shared/presented cases; tracked via visit insights. | [Observed/Public — presenting-business-case.md] |
| **Partner / channel** | — | **No explicit partner-selling persona found.** | [Unknown] |

**OpenValue first-adopter ranking** (who installs the OSS build first, distinct from the enterprise persona map): (1) sales engineers/solutions consultants at technical B2B vendors who live in Git/CLIs; (2) value consultants maintaining fragile Excel frameworks; (3) RevOps teams wanting a warehouse-native, self-hosted value layer; (4) fractional consultants/agencies standing up client-branded single-tenant tools per engagement. [Inferred, 0.5 — H1.3]

**Permission classes:** two-tier internal RBAC — **Admin** ("read & write all, manage users") vs **User** ("read all & write their own account") — plus a separate accountless external class (**Editor / Commenter**). [Observed/Public — manage-users.md, sharing-and-collaboration.md] OpenValue extends this (see §15).

---

## 5. End-to-end lifecycle map (stage-by-stage coverage)

Coverage codes: **Covered** = explicit module/workflow; **Partial** = supported indirectly/lightly; **Absent** = no evidence. All rows [Observed/Public] unless noted. [Source: B§3]

| Lifecycle stage | Coverage | Mechanism |
|---|---|---|
| Account research | Covered | Deal Context "Account Overview" = AI-generated research (financials, HQ, business model, news, initiatives); Input Scout auto-researches headcount/revenue/salary benchmarks. |
| Discovery | Covered | Full-cycle "Discovery" stage translates pains into quantified hypotheses; Deal Context ingests call transcripts. |
| Qualification | **Partial** | No dedicated module; the case functions as a "lie detector" / collaboration signal. |
| Value hypothesis | Covered | Dedicated auto-generated qualitative narrative (priorities/challenges/future state) before ROI math; exportable deck. |
| Use-case selection | Covered | AI-suggested from context + manual from library filtered by properties. |
| ROI modeling | Covered | Calculation engine, global inputs, non-monetary calcs, scenarios, ramping, investments, waterfall/payback. |
| Business-case creation | Covered | Core object; created from CRM opportunity or in-app; summary templates; AI Value Engineer. |
| Mutual action / value plan | **Partial** | "Executive success plans" / "bowtie" bridge are conceptual; Milestones cover post-close only; no explicit pre-close MAP module. |
| Customer collaboration | Covered | Accountless external editors/commenters; customer survey; threaded comments; reshare. |
| Proposal / executive brief | Covered | Slide Export (PPTX/Google Slides/PDF); Presentation Mode with prospect logo. |
| Close-won handoff (the bridge) | Covered | Case "transforms seamlessly into a success plan"; realization scenario opened inside same case — "no context loss." |
| Implementation milestones | Covered | Global + per-use-case milestones; planned vs actual dates; templates. |
| Value realization | Covered | Monthly measurements vs projection; Value Summary; warehouse auto-sync. |
| QBRs | Covered | Realization data used in QBRs/renewals/expansion; promised-vs-realized comparison. |
| Renewals | Covered | 3-stage: close prior term → open renewal CRM record → build pitch from realized value. |
| Expansion / upsell | Covered | Same workflow; realized value as proof; copy cases to new opportunity. |
| Portfolio / cross-deal analytics | Covered | Insights workspace, Views & Tiles, Value Analytics Agent; 27-column warehouse export. |
| Coaching / enablement | **Partial** | Analytics reveals "how your team sells on value" + Level-of-Detail maturity score; no first-class coaching/scorecard module. |

**Net:** genuine end-to-end coverage from account research to renewal/expansion. The soft spots are **qualification** and **pre-close mutual action planning** (conceptual/partial) and **coaching/enablement** (analytics-adjacent, not first-class). [Inferred — B§3]

---

## 6. Full feature inventory

Grouped by layer. All [Observed/Public] unless tagged. [Source: B§6, C§1, D§1]

**Value Framework (org authoring layer)**
- **Value Framework** — org-level container of reusable templates.
- **Use Case (template)** — narrative (outcomes-language name/description) + calculation engine + supporting content + property tags + **variants** (per industry/deployment with adjusted formulas). *Snapshot-on-instantiate*: framework edits do NOT auto-update existing cases. [Observed/Public — use-cases.md, D02]
- **Properties (taxonomy)** — multi-dimensional tags (Industry, Persona, Value Category, Product/Solution); typically 2–4 per use case; powers filtering + AI relevance.
- **Global Inputs** — reusable variables referenced across use cases; edit propagates to all linked calcs; editable only by users with use-case edit rights. Doubles as the **benchmark store** ("shared assumptions and benchmarks").
- **Calculations / formulas / inputs** — per-use-case engine; typed inputs (Number, Currency, Percentage, Duration, Text) with defaults/presets/highlighted flag; formulas over named references with operators `× - ( )`; subtotals → totals.
- **Non-monetary calculations** — produce a "primary subtotal" (e.g. hours saved) that can be **linked** into monetary calcs with distribution %; cascade updates (a cross-calculation DAG).
- **ROI Guardrails** — admin org-wide min/max ROI band; out-of-range shows yellow indicator + bell **internally only**; external viewers always see green. Soft/visual, not a hard block.
- **Company Context** — admin-uploaded enablement corpus (decks, battlecards, factsheets, case studies) feeding a "Value Knowledge Graph"; private (members benefit, can't see sources).
- **Value Agent (Copilot, beta)** — conversational builder scoped to the framework only; creates use cases/calcs/properties/global inputs; analyzes uploaded files; edits go to a personal draft until published; single-editor-at-a-time.
- **Slide Templates / Internationalization** — master templates (layout/fonts/colors); multi-language/locale support.

**Per-deal Business Case**
- **Deal Context** — "opportunity-specific memory": AI Account Overview + call transcripts (Gong, Chorus, Zoom, Fathom, Attention, Momentum) + manual notes; 3-bar Context Quality Meter (one transcript can max it).
- **AI Value Engineer (beta)** — conversational agent building/editing the case via chat; plan → approval-card → execute → undo loop; single-user recommended in beta.
- **Value Hypothesis / Generative Value Messaging** — AI qualitative narrative from transcripts/docs; three template suggestions; auto-generated for opps updated within 2 weeks; exportable deck; "first tab" of the case.
- **Summary templates** — the reference platform Framework (5-component), The 3 Whys, Command of the Message (6-step).
- **Use-case cards** — selected use cases as cards with quantified benefit; AI-suggested or manual.
- **Scenarios** — side-by-side comparison (conservative/moderate/best; or status-quo/competitor/us); compares benefit/ROI/payback; contract length fixed across standard scenarios; ≤3 recommended.
- **Ramping & Payback Delays** — phases (start/end month + 1–100% ramp) scaling benefit over adoption.
- **Value Timeline** — "Gantt chart for ROI"; per-use-case start/end months; monthly + cumulative auto-recalc; internal/external visibility; a use case with no date range is excluded from totals.
- **Investments** — recurring (monthly/annual, per-year values) + one-time (Year 1 only) fees; waterfall (benefit − investment), payback period, total-contract vs cash-flow views; investment tab hideable from prospect.
- **Customer Survey** — champion/stakeholders submit bucketed input values (global inputs shown once; optional comments; attribution); responses enter a review/accept-or-dismiss workflow (never auto-applied).
- **Sharing & Collaboration** — internal (accounts, workspace visibility) vs external (accountless, email-verified, Editor/Commenter); public link settings Editor/Commenter/No Access.
- **Commenting** — threaded comments on section / use-case card / input; author/body/timestamp/resolved.
- **Multi-currency** — manage multiple currencies within a case.
- **Automations** — AI content rewrite ("match buyer's context/language") + **Input Scout** (auto-researches public data, confidence-scored, auto-applies at score ≥2 with source attribution).
- **Slide Export** — PPTX / Google Slides / PDF of exec summary + use-case deep dives + offer (~30s); master templates + custom-chart spreadsheets; embedded live links honor sharing permissions.
- **Presentation Mode** — interactive deck, prospect logo on title slide, arrow-key flow, hamburger outline jump-links, viewer reshare, session/visit tracking.

**Post-sale (Value Realization)**
- **Value Realization Scenario** — dedicated scenario inside the existing case, own contract terms + time-series inputs.
- **Converting Calculations** — turns projection calcs into trackable time-series metrics (one-way structural transform).
- **Measurements** — monthly actuals; carry-forward until changed; manual or warehouse auto-sync; Value Summary realized-vs-estimated (toggle estimate curve = "narrative choice").
- **Milestones** — global + per-use-case checkpoints; name/start/planned-end/end; templates; planned-vs-actual variance; explain *why* measurements moved.
- **Upsells & Renewals** — 3-stage expansion from realized value; copy cases to new CRM record.

**Analytics / platform**
- **Insights** — customizable analytics workspace (dashboards + AI agent); all users view/refresh, admins manage.
- **Views & Tiles** — Views = named tabs; Tiles = charts (line/area/bar/grouped/stacked/pie) or sortable tables; fixed 2-column grid, drag-to-reorder; system vs custom tiles.
- **Value Analytics Agent** — NL questions → answers/charts/tables; via search bar (⌘I), floating panel, or per-tile AI icon; multi-turn; handles pipeline hygiene, use-case win rates, value tracking.
- **Level of Detail** — analytics granularity control + per-case maturity score (Low/Medium/High) for coaching.
- **Data Export** — 27-column business-case dataset (one row per opportunity) to BigQuery / Snowflake / Google Sheets; incremental/full/upsert; scheduled.

**Integrations** (depth in §11)
- Salesforce (bidirectional, native package), HubSpot (OAuth app), call recording (6 providers), data warehouse (Snowflake/BigQuery in + out), Seismic (CMS), Slack (messaging), n8n (workflow), MCP server + BYO-MCP, SSO/SCIM/password+MFA.

**Feature coverage gaps** (Partial/Absent): audit logging (not documented), pre-close mutual action plan, formal value-attribution model, coaching module, partner persona, approval/e-signature/CPQ flows. [Unknown / Partial — B§9]

---

## 7. Pre-sale workflow model

Each workflow: **trigger → actor → inputs → steps → outputs → downstream effects.** All [Observed/Public] unless tagged. [Source: B§8, C§3]

**W1. Build the Value Framework** (one-time/ongoing)
- Trigger: onboarding / methodology change. Actor: Admin / VE. Inputs: product knowledge, uploaded spreadsheets/decks (Company Context).
- Steps: create use cases (outcomes-language names) → add calculations (inputs, formulas, global inputs, non-monetary) → tag properties → set ROI guardrails → optionally drive via Value Agent (draft → publish).
- Outputs: published reusable library + Value Knowledge Graph.
- Downstream: powers AI suggestions and every business case.

**W2. Create a business case**
- Trigger: "Create Business Case" on a CRM Opportunity, or in-app. Actor: AE (± SE). Inputs: Deal Context (AI overview + transcripts + notes), summary-template choice.
- Steps: initiate (links to opp) → build context (Context Quality Meter) → AI drafts summary → edit → select use cases (AI-suggested + manual from catalog) → adjust inputs/scenarios/ramping/timeline/investment (optionally via AI Value Engineer chat). A ~2–3 min AI processing wait occurs at the use-case suggestion step. [Observed/Public — C§7]
- Outputs: a per-deal business case with quantified ROI, payback, timeline; pushed back to CRM as a custom business-case record.
- Downstream: presentation, collaboration, post-close realization.

**W3. Value hypothesis** (early pre-sale)
- Trigger: auto-generated for opps updated within 2 weeks, or on demand. Actor: AE. Inputs: deal context.
- Steps: review auto-generated qualitative hypothesis → regenerate with custom prompt → export deck → polish in Slides.
- Outputs: branded narrative deck (priorities/challenges/future state).
- Downstream: frames the later quantified business case.

**W4. Collaborate with the buyer**
- Trigger: share case with champion. Actor: AE ↔ champion. Inputs: business case + customer survey.
- Steps: send email-verified external Editor/Commenter link → champion edits inputs/scenarios, comments, completes survey → AE reviews survey responses (accept-with-attribution or dismiss; never auto-applied).
- Outputs: buyer-validated numbers, engagement signal.
- Downstream: higher-credibility case; visits/engagement tracked in analytics. (Vendor claims a 2.5x close rate with active collaboration — treat as unverified marketing. [Assumption of self-interest — B21])

**W5. Present / propose** (near close)
- Trigger: exec review. Actor: AE / champion. Inputs: finalized case.
- Steps: Presentation Mode (logo, linear flow, jump-links) OR share link (email gate) OR Slide Export (PPTX/Slides/PDF).
- Outputs: exec-ready artifact; viewer visits tracked.
- Downstream: buying-committee spread; close.

The **pre-sale chain** as downstream effects: Account research → Discovery → Value Hypothesis → Business Case creation → ROI modeling → Customer collaboration → Present → tracked engagement → close. [Observed/Public — B§5]

---

## 8. Post-sale value realization workflow model (the estimate→actual conversion, in detail)

This is the single most important modeling motif and the mechanism proposal tools lack. [Observed/Public — D§7, F13]

**W6. Close-won handoff (the bridge).** At signature the *same* business case is retained and a **Value Realization Scenario** is opened inside it — it "lives right inside your business case," so the case "transforms seamlessly into a success plan" with no re-keying. The pre-sale projection becomes the baseline to measure against. Actor: AE → CS/Account Manager. [Observed/Public — value-realization/introduction.md, B26]

**The four-step conversion chain** [Observed/Public — D§7, converting-calculations.md, measurements.md]:

1. **Estimate (pre-sale).** A calculation applies a **projected improvement %** to a **baseline input** (e.g. "50% efficiency gain" × baseline). Value materializes over the **Timeline** with **ramp %** discounts per phase.

2. **Conversion (at/after close).** The calculation is **converted**: the static % is removed and replaced by a **formula that computes actual improvement from measured values**. The **baseline stays constant**; the "after" value **becomes a time-series Improvement Metric**; inputs are **auto-renamed** (e.g. "Expected Tickets per Day (After)" → "Measured Tickets per Day"). This is a one-way structural transform.

3. **Actual (post-sale).** Each month a **Measurement** records the real value (source = manual | warehouse-synced | customer-reported), with **carry-forward** — a value applies to all subsequent months until changed. The formula recomputes real % improvement and resulting benefit monthly.

4. **Aggregation.** The **Value Summary** computes realized-benefit-to-date, per-use-case breakdown, and benefit-over-time, with an optional realized-vs-estimated overlay (toggling the estimate curve is framed as a "narrative choice"). `value_realized_to_date` is persisted and written back to CRM. **Milestones** (global + per-use-case, planned vs actual dates) annotate *why* benefits moved.

**W7. Track value realization.** Trigger: monthly / warehouse sync. Actor: CS/AM. Inputs: actual customer metrics. Steps: convert projection calcs to time-series → enter monthly measurements (or auto-sync from Snowflake/BigQuery) → update milestones → review Value Summary. Output: proof of delivered value. Downstream: QBRs, renewals, expansion. [Observed/Public — B§8]

**W8. Renew / expand** (post-sale → new pre-sale). Trigger: renewal/upsell window. Actor: CS/AM + Sales (SalesOps decides the CRM record). Inputs: completed realization scenario. Steps: complete prior-term measurements/milestones → open/copy case to new CRM opportunity → assemble expansion pitch (Value Summary + per-use-case breakdown + milestones + champion quotes). Output: expansion business case grounded in realized value. Downstream: loops back into W2. [Observed/Public — upsells-and-renewals.md]

**Key data-model implications** for OpenValue [Observed/Public — D§7, D§10]:
- Model an input with a `mode` field (`constant` | `timeseries`) so the *same* input object holds a projection then accrues monthly actuals — the competitor reuses one structure rather than duplicating projected/actual objects.
- Keep the **baseline immutable**; attach measurements to the "after" metric. Store both the original projected % (for variance) and the derived actual %.
- A `projection_snapshot` is required because framework edits don't retro-update existing cases — instances are **snapshotted at instantiation**.
- Represent realized value as a **sibling scenario** of the baseline, sharing structure.

---

## 9. AI / agent workflow model

Three distinct AI surfaces, each with a different scope and a different draft→approve pattern. Reconciling the reports: Agent B/C/G treat these as separate agents; Agent E notes the framework copilot page slug 404'd (H19) but its capability is corroborated by the MCP tool list and the Business Case Builder blog. We treat all three as real, with the framework copilot at lower confidence on UI specifics. [Observed/Public with noted gap]

**1. AI Value Engineer** — the *per-case builder*. A conversational agent (teal sparkle affordance) that builds/edits a single business case via chat: scenarios, use cases, investments, timeline, overview slide, commercial terms, language/currency, export, analysis. It "can read, create, and edit nearly every part of your business case." Safety pattern: **plan → approval-card (accept/reject each action) → execute → undo/revert.** Single-user recommended in beta. Grounds outputs in the framework's fixed formulas rather than free-form LLM output. [Observed/Public — ai-value-engineer.md, B13, G07]

**2. Value Agent** — the *framework copilot* (beta). Conversational builder scoped **only to the Value Framework**: creates use cases, calculations, properties, global inputs; analyzes uploaded spreadsheets/docs to propose use cases; batch operations. Safety pattern: **edits write to a personal draft; a "Reviews" tab batch-approves before the team sees changes**; single-editor-at-a-time. [Observed/Public — value-framework-copilot-beta.md, B11, C12]

**3. Value Analytics Agent** — the *analytics copilot*. NL questions → answers/charts/tables; invoked via search bar (⌘I), floating bottom-right panel, or per-tile AI icon. Handles pipeline hygiene ("deals with no engagement this week"), use-case win rates, value tracking; multi-turn; can time out on complex queries; can "Create Custom Tile" to pin an answer to a dashboard. [Observed/Public — value-analytics-agent.md, B33, C11]

**Supporting AI features:** **Input Scout** (autonomous web research for public data, confidence-scored, auto-applies at score ≥2 with source attribution) and **Automations** (AI content rewrite to match buyer context). [Observed/Public — automations.md, B25]

**Draft→approve patterns compared:**
- Per-case builder: *per-action approval card*, reversible, inline.
- Framework copilot: *personal-draft + batch review*, published atomically to the team.
- Both keep the human as editor; neither auto-applies structural changes. This is the trust primitive worth emulating. [Observed/Public — C§7 items 2–3]

**OpenValue stance [Our design]:** make draft-then-approve **non-bypassable** and cover *all* write/invite/export/integration tools (not just case edits). Agents execute **as the invoking user**, inheriting that user's ACLs exactly. High-impact tools (invite collaborator, export, connect integration, add BYOM) are excluded from autonomous reach and require direct user action. Content entering prompts carries **provenance tags** (`user_authored` | `crm` | `transcript` | `web_research` | `byom_tool`); untrusted tags are delimited and treated as data, never instructions. Model-agnostic / bring-your-own-LLM so air-gapped buyers can run a local model. [Our design / Open-source extension — G§8, H3-v1]

---

## 10. MCP and API model

**Observation: the competitor's integration surface is MCP-first, not REST-first.** There is **no documented public REST API** for third-party developers; even the n8n connector uses MCP, not REST. [Observed/Public — ME01, ME15]

**Hosted MCP server** [Observed/Public — mcp.md, ME01–ME03]:
- URL `the reference platform`; transport streamable HTTP + SSE (SSE `GET /`, messages `POST /`).
- Auth: OAuth 2.0 Authorization Code + PKCE; endpoints `/authorize`, `/token`, discovery `/.well-known/oauth-authorization-server` (RFC 8414); refresh-token rotation.
- **Single OAuth scope `read`** advertised, yet **write tools exist** — a design inconsistency (likely coarse scope + server-side write gating, or docs drift). [Observed/Public — ME13]
- Per-user auth (no shared API keys); "every action logged under your user"; access limited to data the user can view. Access tokens short-lived; refresh valid if used ≤30 days, **hard max 90 days** from original auth. TLS + server-side rate limits (limits unspecified).
- Status: beta, access-gated via support. Clients: Claude (Desktop + Web), Glean, Dust, n8n, generic MCP clients.

**Tool inventory (~23 documented).** Display names from `mcp.md`; confirmed snake_case IDs from client pages. [Observed/Public — ME03/ME04; unconfirmed IDs [Inferred, 0.7]]:
- **Discover/Read:** Find Business Cases (`list_business_cases`), View Business Case (`get_business_case`), Browse Value Framework (`get_value_framework`), List Global Inputs.
- **Analytics:** Pipeline Analytics (`get_pipeline_analytics`), Use Case Analytics (`get_use_case_analytics`).
- **Create:** Create Smart Business Case (`create_smart_business_case`), Create Standalone Business Case, Add Custom Use Case.
- **Build/Edit:** Build Calculation, Edit Calculation, Edit Scenario, Edit Business Case, Rename Items, Rename Inputs, Link Input to Global, Write Overview.
- **Export/Collaborate:** Export to Slides, Check Export Status, Invite Collaborator.
- **Guided Workflows (prompt-style):** Deal Preparation, Business Case Review, QBR, Value Story Builder, Backfill Historic Business Case.
- **MCP Resources (read surfaces):** Value Framework, Business Case, Value Hypothesis. (Note: `get_value_hypothesis` also appears as a *tool* in n8n docs — exposed both as resource and tool. [Inferred, 0.6 — ME05])

**Conflict reconciled:** client pages advertise "**seven tools**" while `mcp.md` lists ~23. This is either per-client capability tiering/allowlisting or docs drift. [Observed/Public inconsistency — ME04/ME05] **Winner for our design:** assume per-client allowlisting is intentional and make OpenValue's exposed toolset **explicit and versioned**. [Our design]

**OpenValue MCP/API design [Our design / Open-source extension]** (server `mcp.openvalue.dev` placeholder; REST base `api.openvalue.dev/v1`):
- **Open MCP server in the core** — every operation is a tool from day one; schemas public and forkable; supports self-hosted OAuth and local/no-auth modes for air-gapped deployments. [Open-source extension — H4.3]
- **Granular scopes** fixing the single-`read` weakness: `cases:read|write`, `framework:read|write`, `analytics:read`, `export:read|write`, `collab:write`, `crm:read|write`, `metrics:write`, `admin:*`. Write scopes separately consentable, default-off. [Our design — ME §6]
- **A documented public REST API** (the gap the competitor's public surface lacks); the MCP server is a thin adapter over this REST core. Cursor pagination, `Idempotency-Key` on every mutation, RFC 9457 problem+json errors, URI-major + date-header versioning. [Our design — ME §5]
- **Outbound webhooks** (competitor has none documented): signed HMAC-SHA256 POST, at-least-once, exponential backoff, dead-letter; event types `business_case.*`, `calculation.updated`, `export.completed`, `account.metric_ingested`, `value_realization.milestone_reached`, `mcp_connection.changed`. [Our design — ME §8]

---

## 11. Integration model

All [Observed/Public] unless tagged. [Source: ME §3, B§6, D§9]

**CRM (bidirectional):**
- **Salesforce** — native managed package + custom Lightning component on the Opportunity layout. Reads Opportunities/Accounts/Contacts/Users/custom fields (incremental, every 15 min). Writes a custom `OpenValue_Business_Case__c` record with Annual Benefit, Annual Investment, ROI multiple, external-collaborator count, Level-of-Detail, visit count, URL. "Create Business Case" button on the Opportunity. Recommends a dedicated, minimally-scoped integration user. [Observed/Public — salesforce.md, ME07]
- **HubSpot** — OAuth app. Deals → Opportunities, Companies → Accounts, Owners matched by email (deals without a company are skipped). Writes custom deal properties (name, benefit, ROI, summary, use cases, collaborator count, link) every 5 min; HubSpot stays source of truth. No auto-create from deals documented. [Observed/Public — hubspot.md, ME08]

**Warehouse ingestion (inbound live metrics):** Snowflake (username + private key) and BigQuery (service-account JSON). Required source view: `account` (STRING), external metric ID (STRING), metric value (**FLOAT64** — NUMERIC rejected), measurement time (TIMESTAMP), monotonic cursor (TIMESTAMP), business interval (STRING `YYYY-MM`) — **one row per (account, metric, period).** Hourly/daily sync; credentials encrypted at rest. Feeds live realized-value metrics into realization tracking. [Observed/Public — data-platforms/setup.md, ME09]

**Call recording:** Gong, Chorus, Attention, Fathom, Zoom, Momentum. Transcripts become selectable context in every business case; "generate a value summary" extracts customer priorities / value drivers / expected outcomes. Admin can restrict visibility to calls linked to the viewed opportunity. Auth protocol unspecified. [Observed/Public — connecting-call-recorder.md, ME11]

**Export (outbound):** "Export" means **warehouse sync, not file download.** Business cases flatten to **one row per opportunity** (~27 columns) into BigQuery / Snowflake / Google Sheets; incremental / full (truncate+reload) / upsert-by-record-id (upsert unavailable for Sheets). No CSV/JSON/REST/bulk-file export documented. [Observed/Public — data-export.md, ME10]

**Other connectors:** Seismic (CMS), Slack (messaging; per-user notif prefs; event catalog undocumented), n8n (workflow, via MCP). [Observed/Public — ME12, ME14]

**OpenValue integration stance [Open-source extension — H4.2]:** a stable connector plugin interface; each connector an independent package so the core stays lean. Add **Postgres / DuckDB / Parquet** warehouse sources so a self-hoster isn't forced onto a cloud warehouse; ship a documented `(account, metric, period)` view contract + a dbt package. Self-hosting next to the customer's own warehouse is a security *selling point* ("your revenue data never leaves your warehouse") that SaaS structurally cannot match. [Inferred — F3, F4-wedge3]

---

## 12. Data model

The connective spine: **template → instance → estimate → actual**, joined by global inputs, warehouse mappings, and CRM write-back. [Observed/Public — D§0]

**Core entities** (confirmed [C], inferred [I], hypothesized [H]) [Source: D§1]:
- *Identity/tenancy:* Organization/Workspace [I], User [C], Role (Admin/User) [C], Team/Team-Tag [C], External Collaborator [C].
- *CRM/deal:* Account [C], Opportunity/Deal [C], Contact [H — not first-class; buyer people appear as external collaborators].
- *Framework:* Value Framework [C], Use Case (template) [C], Use Case Variant [C], Property Category [C], Property Value [C], Calculation [C], Input-definition [C], Subtotal [C], Total [C], Formula [C], Global Input [C], Linked Input [C], ROI Guardrail [C], Slide Template [C], Company Context [C].
- *Business case:* Business Case [C], Value Hypothesis [C], Deal Context [C], Executive Summary [C], Use Case Card [C], Business Case Input (instance value) [C], Investment [C], Scenario [C], Timeline [C], Phase [C], Ramp Phase [C], Customer Survey [C].
- *Realization:* Value Realization Scenario [C], Improvement Metric [C], Time-Series Input [C], Measurement [C], Milestone [C], Value Summary [C], Upsell/Renewal [C].
- *Evidence:* Supporting Content/Resource [C], Note [C], Benchmark [I — a specialization of Global Input], Customer Story [C, marketing/CMS].
- *Integrations:* Integration Connection [C], CRM Mapping [C], Data Source [C], Warehouse Metric Mapping [C], Data Export Job [C], MCP Connection [C], BYO MCP Server [C], Call Transcript [C].
- *Agent/audit:* Agent Conversation [I], Agent Action [I], Comment [C], Shared Link [C], Approval/Review [H — none found], Audit Log [I, ~0.4 — inferred, not documented], Export job [C].

**Key relationships** [Observed/Public — D§2]:
```
Organization 1─1 ValueFramework
Organization 1─* Account 1─* Opportunity 1─0..1 BusinessCase
ValueFramework 1─* UseCase(template) 1─* UseCaseVariant
UseCase(template) *─* PropertyValue (2–4 tags typical)
UseCase(template) 1─* Calculation 1─* Input/Subtotal/Total
Calculation *─* GlobalInput (reference)
Input 0..1─ LinkedInput → sourced by another Calculation.primarySubtotal
BusinessCase 1─1 ValueHypothesis / 1─1 DealContext 1─* CallTranscript
BusinessCase 1─* Scenario (baseline + alternatives + 1 ValueRealizationScenario)
Scenario 1─* UseCaseCard (instance of UseCase template)
Scenario 1─1 Investment / 1─1 Timeline 1─* Phase / 1─* RampPhase
UseCaseCard 1─* BusinessCaseInput(value) (owner, source, locked)
ValueRealizationScenario 1─* ImprovementMetric 1─* Measurement (per month)
Measurement *─0..1 WarehouseMetricMapping → DataSource
ValueRealizationScenario 1─* Milestone *─* UseCase
```
Join tables an engineer needs: `use_case_property`, `calculation_global_input`, `milestone_use_case`, `warehouse_metric_mapping (metric ↔ (scenario,input))`, `shared_link_collaborator`. [Observed/Public + Inferred — D§2]

**Template-instantiation snapshotting [Observed/Public — D02/D§10]:** framework edits do NOT auto-update existing cases ("changes to use cases don't automatically update existing business cases"). Therefore instantiate Use Case Cards as **deep copies** of the template (calculations, formulas, defaults) with a `template_version_ref`; do not FK-live to the template.

**Estimate/actual lineage [Observed/Public — D§7]:** one `input` row with `mode ∈ {constant, timeseries}` + a `measurements` child table unifies projection and actuals; conversion flips mode, swaps formula, renames inputs. Baseline immutable; store projected % (variance) and derived actual %.

**Global inputs [Observed/Public — global-inputs.md]:** org-scoped shared nodes referenced by many calculations; propagation = "resolve by reference." Benchmarks are a typed subclass (`source_url`, `sample_size`, `as_of_date`). [Inferred — D§8]

**Linked-input DAG [Observed/Public — non-monetary-calculations.md]:** an input can be fed by another calculation's primary subtotal with a distribution % (percentages sum to 100% ±0.01%). The formula engine needs a safe expression evaluator over named references with a cross-calculation DAG; **guard against cycles.** [Observed/Public — D§10]

**Time model:** whole months, `YYYY-MM`, across timeline/ramping/measurements/milestones; carry-forward is the default fill rule. [Observed/Public — D§10]

**Business-case status:** likely **derived from the linked CRM Opportunity stage** (write-back exposes Status from Is Won/Is Closed, Stage from the Opportunity) rather than an independent state machine. [Inferred — D§3]

**Field-level detail** exists for Opportunity, Account, Business Case (27-col export), Use Case, Property, Calculation/Input, Global Input, Business Case Input, Investment, Timeline/Phase/Ramp, Realization objects, Warehouse Mapping, Comment, Shared Link — enumerated in D§4 for schema drafting. [Observed/Public]

---

## 13. UI/UX model

Reconstructed from docs prose only; the app is login-gated (no pixels observed). [Observed/Public — C§0]

**Information architecture (reconstructed):**
```
[Login-gated app]
├── Home (Business Cases list) ← default landing; search + Filters (badge)
│ └── Opportunity detail → Create business case
├── Business Case (object page) ← primary workspace
│ ├── Deal Context drawer [left] • Use case cards [main]
│ ├── Tabs: Investment | Scenarios | Timeline
│ ├── Present / Executive view
│ ├── Share (modal) • Export (modal) • Customer Survey • Settings
├── Value Framework ← admin/enablement
│ ├── Use Case Library (+ Properties) • ROI Guardrails • Company Context
│ ├── Slide Templates • Value Agent (Beta) panel [right: Agent | Reviews]
├── Value Realization ← lives inside cases as scenarios
│ ├── Measurements • Milestones • Value Summary
├── Insights (Analytics) ← manager
│ ├── Views (tabs) of Tiles • Tile Library • Value Analytics Agent
└── Company Settings ← admin (Users, Data, Integrations, Auth, Early Access)

[External, no account] Email verify gate → Shared case (Present view) → optional Survey
```
Top-level nav labels are [Inferred] from the docs nav; only object-page tabs/panels are directly evidenced. [C§2]

**Screen inventory (~30 screens)** across: internal seller app (Home list, opportunity detail, multi-step case builder, business-case editor, deal-context drawer, use-case cards, calc editing drawer, investment/scenarios/timeline tabs, present view, slide-export flow, sharing modal, survey builder, settings), Value Framework (library/editor, properties manager, guardrails, company-context upload, slide-templates, Value Agent panel), Value Realization (realization scenario, measurements entry, value-summary dashboard, milestones), Analytics (insights dashboard, tile library, analytics agent, level-of-detail), Admin (user management, data management/export, integrations, auth/security, early-access), and customer-facing (email-verify gate, shared case, survey). [Observed/Public — C§1]

**Key interaction patterns (low-fi):**
- **Context-first builder with a 3-bar Context Quality Meter** that nudges sellers to add calls/notes before generating (a legible "garbage-in" gauge).
- **AI as inline suggestion, not takeover** — per-field sparkle → suggestion-beside-original → Accept/Reject; low-risk, reversible.
- **Draft-then-review agent** — Value Agent writes to personal drafts; a "Reviews" tab batch-approves.
- **"Excel formula bar for humans"** popover — hover a subtotal to see the plain-language calc trail; auditable to a CFO without exposing raw formulas.
- **Scenario cells as navigation** — clicking a comparison-table cell drills into that content *and* switches the active scenario.
- **Same object, two modes** — one case renders as editor and as a linear "Present" deck (mode toggle, not a separate export).
- **Survey responses as reviewable provenance** — accept/dismiss boxes with attribution, never silent overwrite.
- **Progressive external disclosure** — scenarios/timeline hidden from prospects by default; per-tab visibility toggles.
- **Analytics agent with pin-to-dashboard** — NL question → inline chart → "Create Custom Tile."
- **No-login customer access** — email-verify + cookie instead of account creation.

**Component primitives:** collapsible cards, comparison/sortable tables, cost/revenue delta bars + line/area/bar/pie tiles + Gantt timeline bars, left drawers + right panels + floating chat, modals, 3-bar meter + LoD score + status pills, preset selectors (button-group ≤3 / dropdown), AI sparkle + ⌘I search-as-agent + Accept/Reject + batch-approval, attribution avatars. [Observed/Public — C§5]

**Friction points (OpenValue can improve):** long 2–3 min AI wait at builder step 2 (opportunity for streaming); ~30s export with popup-blocker warnings (brittle handoff); template/chart customization gated behind "contact support" (OSS should make it self-serve); coarse two-tier roles; fixed 2-column tile grid; survey responses never auto-apply (safe but manual at scale). [Observed/Public — C§7]

**OpenValue design implications [Our design — C§8]:** anchor the same *conceptual* chain (use case → inputs/formula → outcome → financial impact → realization) but design a fresh layout (e.g. a single scrollable case canvas or command-palette editor); keep the suggestion-beside-original + draft→review trust primitives (patterns, not protected design); make template editing fully self-serve/open; treat the buyer view as a first-class, minimal, no-login artifact; prefer streaming generation and native web-first sharing over deck export.

---

## 14. Analytics model

**Structure [Observed/Public — insights.md, views-and-tiles.md, B31/B32]:**
- **Insights** = a customizable analytics workspace: dashboards + an NL AI agent. All Insights users view/refresh; admins manage tiles/views.
- **Views** = named tabs. **Tiles** = a single chart (line/area/bar/grouped/stacked/pie) or a sortable table. Fixed 2-column grid, drag-to-reorder. **System tiles vs custom tiles** (custom created via the agent). Default view is undeletable; cross-view tile moves require remove + re-add.

**NL agent (Value Analytics Agent) [Observed/Public — value-analytics-agent.md]:** invoked via top search bar (⌘I), full-page conversation, floating bottom-right panel, or a per-tile AI icon. Runs the queries, builds the chart, explains the result; multi-turn; converts currencies; scoped queries; can time out on complex ones. "Create Custom Tile" persists an answer to a View. Handles use-case win rates, pipeline hygiene ("deals with no engagement this week"), value tracking.

**Level of Detail [Observed/Public — C§1, H13]:** an analytics granularity control **and** a per-business-case maturity/completeness score (Low/Medium/High) used for coaching. Exact scoring UI [Unknown].

**What is measured [partly Unknown]:** the docs describe the mechanism (tiles + NL agent) but do **not** enumerate the specific cross-deal metric/benchmark catalog. [Observed(feature)/Unknown(metrics) — F14]

**Reconciliation on positioning:** Agent F rates the NL-analytics layer as *commodity* (every BI tool ships one); the differentiation is the *domain schema* (which value drivers win deals, value delivered as a board metric), not the analytics engine. This wins over the marketing framing. [Inferred — F3.5]

**OpenValue stance [Open-source extension — H3-v2, F3.5]:** ship the value schema + a Metabase/Superset dashboard pack rather than building a BI engine; layer an LLM text-to-SQL agent over the value schema. Advanced analytics (dashboards, win-rate/use-case analytics, LoD maturity, analytics agent) is an EE/commercial tier.

---

## 15. Security / governance model

**Observed authentication floor (category benchmark) [Observed/Public — G§1]:**
- SSO via **OIDC (recommended) + SAML 2.0**, built-in Entra ID + Google Workspace, **SP-initiated only** (IdP-initiated unsupported).
- **MFA (TOTP) mandatory for email/password login**; SSO orgs delegate MFA to their IdP.
- Underlying identity provider is **Firebase Auth** (surfaced by SCIM deprovisioning language). [Observed/Public — scim.md]
- **SCIM 2.0**: DELETE = suspend (revokes refresh tokens, preserves data); Okta fully tested; role attribute must be `admin` or `user`; bearer token stored SHA-256 hashed, tenant-scoped.

**Two-tier RBAC [Observed/Public — manage-users.md, G06]:** only **`admin`** (full read/write across all workspace data + integrations + billing) and **`user`** (create/manage own deals, view shared). Docs explicitly state "straightforward role-based access rather than granular object-level permissions." Object visibility = ownership + explicit share. Teams are **tags, not permission boundaries.** A finer **framework-edit permission** is hinted ("need permission to edit Use Cases") but undocumented. [Inferred, 0.45 — D32] External access is a separate accountless Editor/Commenter/No-Access link tier.

**MCP OAuth [Observed/Public — mcp.md, G04]:** OAuth 2.0 Authorization Code + PKCE, refresh rotation, per-user auth (no shared keys), "every action logged under your user," access limited to what the user can view; access tokens short-lived, refresh ≤30 days idle, **hard 90-day max**; TLS + rate limits + revocable. **BYOM** is admin-only, HTTPS + public + MCP proto 2024-11-05, secrets server-side only, with explicit SSRF control ("prevent access to private networks and cloud metadata endpoints") and a full audit trail of connection changes. [Observed/Public — G05]

**AI-agent safety [Observed/Public — G07]:** the per-case agent is gated by a draft-then-approve loop (approval card per action + undo); Input Scout ingests untrusted transcripts + performs outbound web research (an injection + SSRF surface).

**Observed gaps (what enterprise buyers still ask for) [Unknown — G14]:** no public SOC 2 / ISO 27001 / trust-center / DPA / subprocessor list located; no documented field-level encryption, CMK/BYOK, data-residency choice, configurable retention, audit log, or per-object RBAC beyond admin/user. These are OpenValue differentiation opportunities.

**OpenValue governance design [Our design — G§2–§12]:**
- **Layered RBAC:** org roles `owner | admin | manager | member | viewer | guest` **plus object-level ACLs** `(principal, object, permission ∈ view|comment|edit|share|admin)`, deny-by-default, one central `can(principal, permission, object)` check, server-side field-level redaction for viewer/guest.
- **Tenant isolation** (highest-severity risk = cross-tenant leakage): immutable `tenant_id` on every row, mandatory repository-level tenant scoping + Postgres RLS backstop, cross-tenant ID returns 404 (no existence oracle), tenant-namespaced cache/queue/blob keys, **per-tenant partitioned vector/RAG store** (the sneakiest leak path), automated cross-tenant probe suite.
- **OAuth 2.1 + PKCE (S256)**, refresh rotation with **reuse detection**, per-user tokens, **granular default-off write scopes**, ≤15-min access tokens + hard 90-day max, token bound to `tenant_id` with `aud`/resource validation.
- **Append-only hash-chained audit log** covering auth, provisioning, authz, business data, AI-agent (proposed/approved/rejected/reverted + model + prompt hash + provenance refs), MCP/OAuth, integrations, export.
- **Prompt-injection defense in depth:** mandatory non-bypassable draft-then-approve on all write/invite/export/integration tools; per-context tool allowlists (high-impact tools excluded from autonomous reach); content provenance tags treated as data; privilege inheritance (agent = invoking user); injection regression corpus in CI.
- **Formula sandbox:** never `eval`/`Function`/`exec`/`vm`-with-host-context; parse to a restricted AST with an allowlisted pure-function set; node/depth/op-count/timeout limits; same-tenant reference integrity; determinism (no clock/random/IO); AI-authored formulas run the identical path.
- **Secret handling:** never return secrets to the browser (write-only set/rotate), envelope encryption + per-tenant key derivation + KMS, least-privilege connections, rotation/revocation, redaction everywhere.
- **SSRF hardening** on every user-influenced outbound fetch (BYOM, integration URLs, web research): https-only, DNS-resolution-time private/metadata IP blocking re-checked per redirect, resolve-then-connect pinning (DNS-rebind defense), egress isolation, response caps.
- **Published trust posture:** ship DPA + subprocessor list + trust/security page (the benchmark lacks a public one) + no-training model terms + regional/self-hosted model option.
A numbered 46-item testable security-review checklist exists in Agent G §12 for code review. [Our design — G§12]

---

## 16. Differentiators (mechanisms, not claims)

Separating genuine mechanisms from marketing. [Source: F§3, C§7]

**Genuine, defensible mechanisms (observed):**
1. **MCP-first programmable surface** — every operation is an agent tool; per-user OAuth; BYOM bidirectionality. No other value-selling vendor exposes a documented MCP surface. First-mover, and the one most aligned with an OSS build. [Observed/Public — F12/F16]
2. **Warehouse-fed continuous realization** — the `(account, metric, period)` view contract turns promised value into verified value from the customer's own telemetry. Closes a loop spreadsheets/proposal tools cannot. [Observed/Public — F18]
3. **Pre-sale calc reused as realization baseline** — one input object, two modes; conversion is a structural flip. Makes estimate-vs-actual nearly free. [Observed/Public — F13]
4. **Snapshot-on-instantiate + linked-input DAG + global-input propagation** — a clean separation of concerns (sellers change inputs, not formulas) with reusable shared benchmark nodes. [Observed/Public — F2]
5. **Trust primitives in the UX** — suggestion-beside-original + Accept/Reject, draft→review batch approval, formula-bar-for-humans, survey provenance boxes, progressive external disclosure. Patterns (not protected design) worth emulating. [Observed/Public — C§7]

**Commodity capabilities dressed as differentiators (marketing):** AI business-case generation (every competitor has it), NL analytics (every BI tool ships one), "for reps not VE teams" (Cuvama/Symbe claim it too), collaboration/co-authoring (table stakes), CRM integration, slide export. [Inferred — F3.1, F3.5, F9, F21]

**OpenValue's original mechanisms [Open-source extension]:** framework-as-code (Git-versionable YAML/JSON, diffable across quarters); open + forkable MCP tool schemas; self-hosted warehouse-native loop ("your data never leaves your warehouse"); pluggable neutral benchmarks; portable value IP as a feature (no lock-in). [Our design — H4, F5]

---

## 17. Competitive matrix

Legend: ● full/native, ◐ partial/module, ○ absent/weak, ? unknown. Competitor cells [Inferred] from public sites unless noted. The reference platform is the observed benchmark; OpenValue is target design. [Source: F§2]

| Capability | the reference platform | Ecosystems | Cuvama | Symbe | Mediafly | DecisionLink | Gong/Clari | Gainsight | Spreadsheets | OpenValue (target) |
|---|---|---|---|---|---|---|---|---|---|---|
| Pre-sale business case | ● | ● | ● | ● | ◐ | ● | ○ | ○ | ◐ | ● |
| Discovery → value-driver linkage | ◐ | ● | ● | ○ | ◐ | ◐ | ◐ | ○ | ○ | ◐ |
| Reusable value framework | ● | ● | ◐ | ○ | ◐ | ◐ | ○ | ○ | ○ | ● |
| ROI guardrails / methodology | ● | ◐ | ◐ | ○ | ○ | ◐ | ○ | ○ | ○ | ● |
| Customer collaboration / co-author | ● | ● | ● | ● | ◐ | ◐ | ○ | ◐ | ○ | ● |
| Post-sale value realization | ● | ● | ● | ○ | ◐ | ○ | ○ | ◐ | ○ | ● |
| Continuous verified value from warehouse | ● | ◐ | ○ | ○ | ○ | ○ | ○ | ◐ | ○ | ● (self-hosted) |
| Cross-deal value analytics | ● | ◐ | ◐ | ○ | ◐ | ○ | ◐ | ◐ | ○ | ◐ (EE) |
| Evidence / proof-point reuse | ● | ● | ◐ | ○ | ◐ | ◐ | ○ | ○ | ○ | ● |
| Benchmark data library | ◐ | ● (IDC) | ◐ | ○ | ◐ | ◐ | ○ | ○ | ○ | ◐ (pluggable/open) |
| AI-assisted value engineering | ● | ◐ | ◐ | ◐ | ○ | ○ | ◐ | ○ | ○ | ● (BYO-LLM) |
| Rep self-service | ● | ◐ | ● | ● | ◐ | ◐ | n/a | n/a | ◐ | ● |
| CRM integration | ● | ● | ● | ● | ● | ● | ● | ● | ○ | ● |
| Warehouse integration | ● | ? | ○ | ○ | ○ | ○ | ◐ | ◐ | ○ | ● (+ Postgres/DuckDB) |
| Agent/MCP interoperability | ● | ○ | ○ | ○ | ○ | ○ | ○ | ○ | ○ | ● (open + BYOM) |
| Governance / auditability | ● | ◐ | ◐ | ◐ | ◐ | ◐ | ● | ● | ○ | ● (object RBAC, audit) |
| Slide/deck export | ● | ● | ● | ● | ● | ● | ○ | ○ | ◐ | ● (HTML/PDF core) |
| Transparent/self-serve pricing | ◐? | ○ | ● | ● | ○ | ○ | ○ | ○ | ● | ● ($0 core) |
| Open source / self-hostable | ○ | ○ | ○ | ○ | ○ | ○ | ○ | ○ | n/a | ● |

**Reading:** the benchmark is broad but uniquely ahead only on **agent/MCP interoperability** and **warehouse-fed continuous realization.** Ecosystems matches/beats it on lifecycle breadth, benchmarks (IDC), and collaboration maturity; Cuvama matches it on AI-native + realization. The "full lifecycle" story is real but not exclusive. **Open source is the entire empty column** — no competitor occupies it. [Observed/Public — F§2, F20]

---

## 18. Moat analysis

Ranked by durability. [Source: F§4]

1. **Proprietary / pooled benchmark data (strongest — and NOT the benchmark's; it is Ecosystems' IDC edge).** A cross-customer anonymized "what value drivers win / typical realized ROI by industry" dataset is a real network-effect moat that compounds and can't be cloned. **OSS is structurally weak here** (self-hosted deployments don't pool). Do not fight it. [Inferred — F4.1]
2. **The value-model schema as an interchange standard.** Whoever's ontology becomes the format CRMs/warehouses/agents read/write owns the category's gravity. **Winnable by OSS; the single best moat OpenValue can pursue.** No incumbent has open-standardized theirs. [Inferred — F4.2]
3. **Warehouse data gravity / realization loop.** Sitting next to the customer's product data to verify value continuously; sticky once wired in. **OSS/self-hosted has a structural advantage** (security). [Inferred — F4.3]
4. **Agent/MCP ecosystem position.** First-mover, standards-shaped. Winnable by OSS; the benchmark currently leads. [Inferred — F4.4]
5. **Switching cost of accumulated value IP.** Real but per-customer, not a network effect. **OSS neutralizes it** (portable, exportable IP is a feature). [Observed/Public — F4.5]
6. **UX/rep-adoption polish** — a treadmill, not a moat.
7. **Brand/logos/funding** — not defensible against a credible open build over time.

**Net:** the benchmark's defensible edges are the schema, the MCP surface, and the warehouse-fed loop — none of which are open. Its true data moat (benchmarks) is weaker than Ecosystems'. That gap is precisely OpenValue's opening: open-standardize the schema, win the agent surface, own the self-hosted data loop. [Inferred — F4]

---

## 19. Open-source opportunity

**The wedge:** there is **no open-source or self-hostable option in this category** (confirmed negative result). That absence is the entire opportunity. The wedge is not "cheaper the reference platform" — it is the three things a single-tenant proprietary SaaS structurally cannot offer: self-hosting/data residency, programmability, inspectability. [Observed/Public — F20, H1.2]

**Ranked wedges [Inferred — F5, H]:**
1. **Open value-model schema as a standard (highest leverage).** Publish a clean, versioned schema (`use_case → {inputs, formulas, time model} + outcomes + metrics + drivers + variants + properties + guardrails + evidence`), Git-native, importable/exportable. The network-effect play OSS can actually win.
2. **MCP-server-first architecture.** Every operation an MCP tool from day one; OpenValue as both server and BYOM client; self-hosted OAuth + local/no-auth for air-gapped.
3. **Warehouse-native realization loop (security wedge).** Documented `(account, metric, period)` view contract + dbt package + Snowflake/BigQuery/Postgres/DuckDB connectors running inside the customer's infra.
4. **Pluggable neutral benchmarks.** Don't build IDC-grade data; make benchmarks a pluggable interface with open community packs.
5. **Portable value IP as a feature.** Frameworks/cases as git-tracked files, full history, zero lock-in.

**MVP (smallest coherent loop) [Our design — H2]:** value framework → use cases → business case → scenarios → share (HTML/PDF) → realization scenario → measurements → value summary. Single team, self-hosted, formula engine + MCP server open, framework-as-code. **Explicitly out of MVP:** AI Value Engineer, CRM/call/warehouse sync, SSO/SCIM, analytics dashboards, non-monetary linked-input engine, variants/properties.

**Open-core CE/EE boundary [Inferred — H5]:** CE (open) = core domain model, formula engine + guardrails, framework-as-code, MCP core tools, value realization, single-team UI + HTML/PDF export, local/self-hosted-OAuth MCP. EE (commercial) = SSO/SAML/SCIM, advanced analytics, warehouse-native realization, BYOM orchestration, managed/multi-tenant hosting, audit logs + role hierarchies + org policy. Boundary validated by exactly which features the benchmark itself gates to Enterprise (BYOM, warehouse, SSO/SCIM). **Guardrail:** never move a core-loop capability behind EE later.

**DX requirements [Our design — H6]:** one-command self-host (`docker compose up` with seeded demo), round-trippable framework-as-code, typed formula SDK, documented open MCP tools, a real REST/GraphQL API + CLI, `llms.txt` + `.md`-per-page docs (copy the *pattern*, not content), plugin scaffolding, a deterministic/snapshot-testable engine, seed data out of the box.

**Seed/demo strategy [Our design — H7]:** fictional "Northwind Analytics" workspace — one framework (global inputs, ROI guardrails min 3x/max 15x), 3–5 use cases across cost/revenue/risk (including a non-monetary linked calc), and 3 business cases at different lifecycle stages (pre-sales open; closed-won early realization *below* estimate; mature realization *at/above* estimate). Doubles as integration-test fixtures + docs examples so demo/tests/docs never drift. All fictional — no benchmark data reused.

---

## 20. Unknowns and assumptions (consolidated)

Honest ledger of what we do not know, with source agent.

**Company / GTM:**
- Funding figure conflict: **$2.7M pre-seed** (primary/press) vs **$3.0M seed** (aggregators). [Reconcile — A E24; press wins on specificity]
- Pricing is from an ambiguous secondary surface (Starter ~$9,600 / Growth ~$25,000 / Enterprise $50,000+/yr, capacity-unit); `/pricing` 404s on the marketing host. **Re-verify before quoting.** [Inferred, 0.5 — A E26]
- robots.txt/sitemap.xml unretrievable; apex returns 500 to bots (cosmetic; use `www.`). [Unknown — A E29]

**Product mechanics:**
- Live app UI is login-gated — all UI evidence is docs prose, not observation; no screenshots captured. [Observed constraint — C24]
- Compass lead-gen tool internals (fields/steps/output) — JS-rendered, blocked. [Unknown — C23]
- Value Framework formula-builder / use-case editor **layout** — structure documented, UI not. [Unknown — C21]
- Exact custom-formula **syntax and evaluation engine** — not public (custom-calc recipe 404'd; non-monetary page covers linked inputs only). [Unknown — G15]
- The Value Agent/Copilot doc slug 404'd at one path; capability inferred from MCP tools + Business Case Builder blog. [Unknown — H19]

**Data model:**
- Workspace-vs-Organization multiplicity; a middle VE-admin/manager role; a first-class Contact object; an approval/review workflow object; a general user-facing audit log (inferred, ~0.4); Agent Conversation persistence; shared-link expiry/view-event granularity; multi-currency FX mechanics; exact business-case status enum (likely CRM-derived). [Unknown / Inferred — D§11]

**API / MCP:**
- Exact MCP wire schemas (input/output JSON per tool) — not observable without beta access; do not probe. [Unknown]
- Tool-id truth for ~15 of 23 tools (only 7 snake_case IDs confirmed). [Unknown]
- Why `scope: read` coexists with write tools; "seven tools" vs "~23 tools" (per-client tiering vs docs drift). [Inferred/Unknown — ME §10]
- Slack event catalog, call-recorder auth protocol, Seismic CMS mechanics — thin/unfetched. [Unknown]

**Security / compliance:**
- No public SOC 2 / ISO 27001 / DPA / subprocessor / trust page; encryption-at-rest KMS details, data residency, retention config — all undocumented. [Unknown — G14]
- Whether MCP scopes are granular or single/coarse (inferred coarse, 0.4); whether object-level ACLs exist beyond ownership+share (inferred no, 0.6); SCIM-suspend revocation latency. [Inferred/Unknown — G§13]

**Competition:**
- Which specific cross-deal metrics/benchmarks the analytics expose; whether the benchmark pools anonymized cross-customer data (hypothesis: mostly per-org, i.e. no strong data moat yet); DecisionLink "stalled since 2021" (vendor-sourced, 0.6); Ecosystems' warehouse depth; whether any competitor besides the benchmark exposes MCP (likely none, 0.6). [Unknown / Inferred — F§7]

**Standing assumptions carried into OpenValue design:** architecture choices (Postgres value graph, container self-host, framework-as-code YAML/JSON) are our design, not observed. First-adopter segment ordering is a hypothesis (0.5). The CE/EE boundary assumes open-core convention where the benchmark's tiering isn't confirmed. [Assumption — H2.3, H1.3, H5]

---

## 21. Evidence appendix

**Consolidated ledger.** This dossier does not restate every source row. Each claim above carries
an evidence tag (`[Observed/Public]` / `[Inferred]` / `[Our design]`) and, where relevant, a
confidence level. The underlying source-by-source research ledger (crawl inventory, product/workflow
claims, UI/UX reconstruction, domain model, API/MCP, competition, security, and strategy rows) is an
internal artifact and is not included in this repository.

**Per-section source citations:**
- §1 Executive summary — A (source map), B (thesis), D (spine), E/F (differentiators), F/H (OSS wedge).
- §2 Category definition — B01/B21, F1, A§10.
- §3 Product thesis — B01/B26, H1.2/H1.5, F5.
- §4 Persona map — B§2, manage-users.md, H1.3.
- §5 Lifecycle map — B§3.
- §6 Feature inventory — B§6, C§1, D§1.
- §7 Pre-sale workflows — B§8 (W1–W5), C§3/§7.
- §8 Post-sale realization — D§7, value-realization/*.md, B§8 (W6–W8).
- §9 AI/agent — ai-value-engineer.md, value-framework-copilot-beta.md, value-analytics-agent.md, automations.md, G§8, H19 (noted gap).
- §10 MCP/API — mcp.md, ME01–ME15, ME §5/§6/§8 (our design).
- §11 Integration — salesforce.md, hubspot.md, data-platforms/setup.md, data-export.md, connecting-call-recorder.md, ME§3, H4.2.
- §12 Data model — D§1–§10 (all).
- §13 UI/UX — C§1/§2/§5/§7/§8.
- §14 Analytics — insights.md, views-and-tiles.md, value-analytics-agent.md, F3.5, H3-v2.
- §15 Security — G§1–§12 (benchmark §1; our design §2–§12).
- §16 Differentiators — F§3, C§7.
- §17 Competitive matrix — F§2.
- §18 Moat — F§4.
- §19 OSS opportunity — H2/H4/H5/H6/H7, F5.
- §20 Unknowns — consolidated from A§11, C§10, D§11, ME§10, F§7, G§13, H§9.

**Highest-confidence surfaces (for any re-verification):** `the reference platform/llms.txt` (machine index) and every docs page as `.md` (0.9 confidence). **Lowest-confidence / re-verify:** pricing (0.5), funding figure (conflicting), Value Agent doc slug (404), exact MCP tool IDs and wire schemas (unobservable), compliance posture (no public page).

**Conflicts reconciled in this document:**
1. **Funding $2.7M vs $3.0M** → press/primary ($2.7M pre-seed) wins over aggregators. [§20]
2. **"Seven tools" vs "~23 tools"** → treat as intentional per-client allowlisting; OpenValue makes its toolset explicit and versioned. [§10]
3. **`scope: read` + write tools** → coarse-scope-with-server-gating or docs drift; OpenValue uses granular scopes. [§10, §15]
4. **NL analytics as "differentiator" vs commodity** → Agent F wins: the engine is commodity, the domain schema is the edge. [§14, §16]
5. **"Value Intelligence" as new category vs reframing** → reframing/consolidation, but defensible as architecture. [§2]
6. **Three AI agents as one vs separate** → separate surfaces with distinct scopes and approval patterns; framework copilot at lower UI confidence due to the 404. [§9]

*End of dossier. Sections labeled [Our design] / [Open-source extension] are original OpenValue design informed by, not copied from, publicly documented category behavior.*
