# Spec 5 — UX-First Product

**Status:** Implementation-ready. Author: Spec 5 (UX). Depends on the canonical dossier (`docs/product-dossier.md`) and the internal research corpus.
**Scope:** The complete OpenValue user experience — information architecture, navigation, every core screen, a component inventory, and interaction specs a coding agent can build from without re-reading the research.
**Clean-room discipline:** Patterns may match observed value-selling workflows; **the visual design and layout are ours**. No the reference platform pixels, colors, brand, or proprietary copy are reproduced. Every product behavior carries an evidence tag; everything beyond observed behavior is labeled **[Our design]** or **[Open-source extension]**.
**Evidence tags:** `[Observed/Public]` (stated in a public source), `[Inferred]`, `[Assumption]`, `[Unknown]`. Confidence carried where the source reports it.
**Fixed stack:** TypeScript strict; Next.js 15 App Router (single app: UI + REST route handlers); React 19 + lightweight component approach (no heavy UI-kit lock-in); Prisma on SQLite (Postgres-compatible) for the demo; MCP server via `@modelcontextprotocol/sdk` over HTTP in the same app; Vitest; deterministic seed. AI behind a provider abstraction with a no-key **MOCK MODE** (offline demo); Anthropic default when `ANTHROPIC_API_KEY` set. In-process job scheduler (no Redis). Runs with `npm install && npm run db:setup && npm run seed && npm run dev`.

---

## The three frictions we exist to beat

The observed product has three named UX weaknesses [Observed/Public — agent-c §7]. They are our north star; every design choice below is measured against beating them.

1. **2–3 min AI wait at builder step 2, wait-state only.** → **We stream.** Use-case suggestions and case generation render incrementally as skeleton cards that fill in; the user can edit already-arrived content while the rest generates; MOCK MODE streams the same shape deterministically so the demo shows the win offline. [Our design]
2. **~30s export with popup-blocker warnings, brittle deck handoff.** → **Web-first share is the default.** The primary deliverable is a live, no-login shareable URL rendered by our own present-mode component (instant, deterministic). PDF is a secondary client-render; PPTX is an optional background job with a status chip, never on the critical path. [Our design]
3. **Calc/use-case editing gated behind admin consultation; template/chart branding gated behind "contact support."** → **Self-serve everything.** Anyone with `edit` on an object edits its formulas inline through an open formula builder; branding, templates, and tiles are user-editable in-app. No support gate exists in OpenValue. [Open-source extension]

Additional edges we improve: fixed 2-column tile grid → responsive resizable grid [Our design]; coarse two-tier roles → layered RBAC surfaced in the share/permission UI [Our design, per Spec on security]; survey manual accept load → batch accept-with-attribution [Our design].

---

## Goals

1. Deliver an original, coherent UX covering the full lifecycle: framework authoring → business-case building → collaboration/present → close → value realization → analytics → admin. [Observed/Public — dossier §5]
2. Make the **same business-case object** render in three modes — **Edit**, **Present**, and **Shared (customer)** — from one component tree, not three exports. [Observed/Public — agent-c §7.6; layout Our design]
3. Preserve the observed **trust primitives** (suggestion-beside-original + Accept/Reject; draft→review agent gating; formula-bar-for-humans; survey provenance; progressive external disclosure) as *patterns*, rebuilt in our layout. [Observed/Public — agent-c §7]
4. Beat the three frictions above with streaming, web-first sharing, and self-serve editing. [Our design]
5. Ship an **offline, seeded demo** that walks a first-run user from empty state to a presented case in minutes, with MOCK MODE AI. [Our design]
6. Meet baseline accessibility (WCAG 2.1 AA targets) and be usable on tablet/mobile for read/present/approve flows. [Our design]

## Non-goals

- Not building a BI engine; analytics is a value-schema + tile pack with an optional text-to-SQL agent. [Open-source extension — dossier §14]
- No native mobile app; responsive web only. [Our design]
- No pixel-level parity with any competitor; no deck-export-first workflow. [Our design]
- No first-class coaching/scorecard module beyond a Level-of-Detail score surfaced inline. [Observed/Public — dossier §5, partial]
- No pre-close mutual-action-plan module in MVP (post-close milestones only). [Observed/Public — dossier §5, partial]

---

## User stories (numbered, per persona)

**Value Engineer / Admin (framework author)**
- U1. As a VE, I author a use case (name, description, typed inputs, formula, property tags) in a self-serve formula builder without asking anyone's permission, and publish it to the library. [Observed/Public; self-serve = Open-source extension]
- U2. As a VE, I edit a global input once and see which use cases reference it before I save. [Observed/Public — dossier §6]
- U3. As an admin, I set an ROI guardrail band and it flags out-of-range cases internally without blocking them. [Observed/Public — dossier §6]
- U4. As a VE, I drive framework changes through the Framework Agent, review batched drafts, and publish atomically. [Observed/Public — dossier §9]

**Account Executive / SE (case builder)**
- U5. As an AE, I create a business case from an opportunity, feed it deal context, and watch use cases stream in rather than staring at a 2–3 min spinner. [Observed/Public; streaming = Our design]
- U6. As an AE, I edit any input inline and read the plain-language calc trail on hover to defend a number to a CFO. [Observed/Public — agent-c §7.4]
- U7. As an AE, I build conservative/moderate/best scenarios and compare benefit/ROI/payback side by side; clicking a cell jumps me into that scenario's content. [Observed/Public — agent-c §7.5]
- U8. As an AE, I set an investment and a value timeline and see net-benefit and payback recompute live. [Observed/Public — dossier §6]
- U9. As an AE, I share a live link with a champion in one click and present the same case full-screen without exporting a deck. [Observed/Public; web-first = Our design]
- U10. As an AE, I choose exactly which tabs (scenarios, timeline, investment) the buyer sees. [Observed/Public — agent-c §7.8]

**Champion / CFO (external buyer)**
- U11. As a champion, I open a shared case with only an email (no account), read a clean present-first view, and comment or answer a survey. [Observed/Public — agent-c §6]
- U12. As a champion, I answer only the inputs I know, add comments, and skip the rest. [Observed/Public — agent-c §3, flow 4]

**Customer Success / AM (realization)**
- U13. As a CS manager, at close I convert the projection into a trackable realization scenario inside the same case with no re-keying. [Observed/Public — dossier §8]
- U14. As a CS manager, I enter monthly measurements (or let the warehouse sync) and see realized-vs-estimated curves with an estimate-overlay toggle. [Observed/Public — agent-c §8]
- U15. As a CS manager, I add milestones with planned-vs-actual dates to explain *why* the curve moved. [Observed/Public — dossier §8]

**RevOps / Manager (analytics + admin)**
- U16. As a manager, I ask an NL question and pin the answer as a tile to a view. [Observed/Public — agent-c §7.9]
- U17. As an admin, I manage users, roles, integrations, and auth from settings. [Observed/Public — agent-c §5E]
- U18. As an admin, I rebrand the app and export templates myself, no support ticket. [Open-source extension]

**First-run demo user**
- U19. As a first-run user with a seeded workspace, I am guided from an empty home to a fully presented sample case via a dismissible checklist. [Our design]

---

## Information architecture + main navigation

**Design decision [Our design]:** Replace the observed drawer+tabs object page with a **single scrollable Case Canvas + persistent right rail (Context/AI)** and a **left global nav rail**. A **command palette (⌘K / Ctrl-K)** is the power-user spine, subsuming the observed ⌘I analytics search into a global action bar. This is our layout, not the competitor's.

```
OpenValue app (authenticated)
├── ⌘K Command palette (global): jump to case, run AI action, create, navigate, search
├── Left nav rail (persistent, collapsible to icons)
│ ├── Home → Case list (default landing)
│ ├── Framework → Use-case library, properties, global inputs, guardrails, branding, Framework Agent
│ ├── Realization → cases in realization mode + portfolio realization roll-up
│ ├── Analytics → Views of Tiles + Analytics Agent
│ └── Settings → Workspace, Users & Roles, Integrations, Auth & Security, Branding, Data & Export, Early Access
├── Case Canvas (the object page) ← one component, three modes: Edit / Present / Shared
│ ├── Header: case name · scenario switcher · mode toggle (Edit|Present) · Share · Export(secondary)
│ ├── Segmented in-canvas sub-nav (anchors, not page loads): Overview · Use Cases · Investment · Scenarios · Timeline · Realization · Survey
│ ├── Main column: streaming use-case cards + section anchors
│ └── Right rail (tabbed): Context · AI · Comments · Activity
└── Top-right: workspace switcher · user menu · notifications

[External, no account] Email-verify gate → Shared Case (Present-first) → optional Survey / Comments
```
Nav labels are **[Our design]**; the underlying areas map 1:1 to observed product areas [Observed/Public — agent-c §2]. Realization is a first-class nav item AND an in-canvas mode (a case in realization still lives at its own URL). [Our design]

**Routing (Next.js App Router):**
```
/ Home / case list
/cases/[caseId] Case Canvas (Edit) — ?scenario=, #anchor
/cases/[caseId]/present Present mode (internal, full-screen)
/framework Framework library
/framework/use-cases/[id] Use-case + formula editor
/framework/global-inputs Global inputs
/framework/agent Framework Agent (drafts/reviews)
/realization Realization portfolio
/analytics Views + tiles
/settings/* Admin areas
/share/[token] External shared case (no auth; email-verify gate)
/share/[token]/survey External survey
```
REST route handlers live under `/api/*` in the same app; MCP server mounts at `/api/mcp` (streamable HTTP). [Fixed stack]

---

## Core screens

### 1. Home / Case list `/`
**Layout [Our design]:** left nav rail; main area = header (workspace name, "New business case" primary button, search), a **filter bar** (chips, active-count badge), and a **case list** that toggles between **table** (default, dense) and **card** views (the observed docs left format [Unknown] — we ship both, table default). [Observed filters — agent-c C03; view toggle = Our design]
- Columns: Name, Account/Opportunity, Owner (avatar), Status pill (Draft/Open/Won/Lost/In-Realization), Annual Benefit, ROI, Level-of-Detail chip (Low/Med/High), Updated. [Observed fields — dossier §6; LoD — agent-c §D]
- Default filter: `status ∈ {Draft,Open}` + `owner = me`, matching the observed default, but every filter is user-changeable and savable as a named view. [Observed default — C03; saved views = Our design]
- Row click → Case Canvas. Row hover → quick actions (Share, Present, Duplicate).
- **Empty state** (no cases): see Empty states & onboarding.

### 2. Business Case Canvas (Edit mode) `/cases/[caseId]`
The primary workspace. **Single scrollable canvas** with a sticky header and a sticky segmented sub-nav; a **persistent right rail** replaces the observed left context drawer. [Our design; content per Observed]

**Header (sticky):** case name (inline-editable) · **scenario switcher** (dropdown, shows active scenario) · **mode toggle Edit|Present** · **Share** (primary) · **Export** (secondary, dropdown: Live link / PDF / PPTX) · overflow menu (Duplicate, Settings, Delete). [Observed elements — agent-c W1; layout Our design]

**Sub-nav (sticky, anchors):** Overview · Use Cases · Investment · Scenarios · Timeline · Realization · Survey. Clicking scrolls to the section and highlights it; sections are all on one canvas (no page reload), which is our answer to the observed tab-strip. [Our design]

**Main column, top-to-bottom:**
- **Overview section** — the value-hypothesis narrative (AI-generated qualitative summary: priorities/challenges/future state) with a summary-template selector; editable rich text; "Regenerate" streams a fresh draft. [Observed/Public — dossier §6, value hypothesis]
- **Use-case cards** — a vertical stack (see Business-case builder UX). [Observed/Public — agent-c C02]
- **Investment**, **Scenarios**, **Timeline**, **Realization**, **Survey** — anchored sub-sections (detailed below), each collapsible.

**Right rail (tabbed, collapsible to a rail):**
- **Context tab** — replaces the observed left Deal Context drawer. Sections: **Account Overview** (AI research: financials, HQ, news), **Call Transcripts** (list + "generate value summary"), **Additional Context** (free-text, autosave). A **Context Quality Meter** (3 segments) sits pinned at top: adds nudges "add a call to improve suggestions." Admin/editor can drag-reorder and include/exclude sections. [Observed/Public — agent-c C01; right-rail placement = Our design]
- **AI tab** — the **Case Agent** (conversational builder). Plan → per-action **approval card** (Accept/Reject each) → execute → **Undo**. Streams. Never auto-applies structural changes; high-impact actions (invite, export, connect integration) are excluded from autonomous reach and require direct user action. Provenance tags on injected content. [Observed/Public — dossier §9; non-bypassable gating = Our design per security spec]
- **Comments tab** — threaded comments scoped to section / card / input; author, body, timestamp, resolved. [Observed/Public — dossier §6]
- **Activity tab** — append-only change feed (who changed which input, AI actions proposed/approved/reverted). [Our design, backed by audit log — dossier §15]

### 3. Value Framework editor `/framework`, `/framework/use-cases/[id]`
**Library screen:** searchable/filterable grid of use-case templates (filter by property: Industry/Persona/Value Category/Product). Left column: sub-nav (Use Cases · Properties · Global Inputs · ROI Guardrails · Branding · Agent). "New use case" primary. [Observed/Public — agent-c §B]
**Use-case editor:** two-pane — left = metadata (name in outcomes language, description, property tags, variants), right = **calculation editor** with the **formula builder** (see Value-framework editor UX). Snapshot-on-instantiate is surfaced with a banner: "Editing this template does not change existing business cases." [Observed/Public — dossier §12 snapshotting]

### 4. Formula builder (inside use-case editor)
A **form-based calc editor**, not a node graph (matches the "Excel formula bar for humans" framing) [Inferred — agent-c §10 hypothesis]. Rows of typed inputs; a formula field with an **operator/token picker** and autocomplete over named references (inputs, subtotals, global inputs); live **result preview** with sample values; a **plain-language trail** render of the formula; validation errors inline. Formulas are parsed to a **restricted AST** (no eval), cycle-guarded. Anyone with `edit` authors formulas — no admin gate. [Observed structure — dossier §12; self-serve + safe eval = Our design/security spec]

### 5. Analytics — Views + Tiles + Agent `/analytics`
**Views** = named tabs. **Tiles** = one chart (line/area/bar/grouped/stacked/pie) or a sortable table. We replace the observed **fixed 2-column grid** with a **responsive resizable grid** (drag to reorder AND resize; tiles reflow 3-col desktop → 1-col mobile). [Observed structure — agent-c C10; resizable grid = Our design]. Each tile: title, chart/table, expand, per-tile AI icon, export-image. **Tile Library** modal: search, toggle system tiles, "Create Custom Tile." **Analytics Agent**: invoked from ⌘K or a docked panel; NL → streamed answer + inline chart → "Pin as tile." [Observed/Public — agent-c C09–C11]

### 6. Realization / Measurements `/realization`, and Realization section in the Canvas
Portfolio roll-up screen lists cases in realization with realized-to-date, variance chips. Inside a case, the **Realization section** hosts: **conversion action** (projection → time-series, one-way, with a confirm dialog explaining the transform and input renames), **Measurements** table (metric rows → expandable monthly rows, editable, carry-forward, live recalc; source badge manual/warehouse/customer), **Value Summary** (realized-vs-estimated curve with "show estimated" toggle + totals + per-use-case breakdown), and **Milestones** (grouped global-then-use-case; planned vs actual dates; checkbox complete; progress/delayed summary cards). [Observed/Public — agent-c §C, §8]

### 7. Settings / Admin `/settings/*`
Tabs: **Workspace** (name, locale, currency), **Users & Roles** (table: avatar+name, email, role, teams, status, integration status; invite modal; row actions pause/resume/remove), **Integrations** (CRM, call recorders, warehouse in/out, MCP + BYOM add-server with auth None/API-key/OAuth2, Slack), **Auth & Security** (password+MFA, SSO OIDC/SAML, SCIM), **Branding** (logo, colors, slide-template editor — self-serve, no support gate), **Data & Export** (warehouse export jobs + schedule + CSV/JSON download), **Early Access** (per-user beta toggles). [Observed/Public — agent-c §E; self-serve branding + CSV/JSON = Our design/OSS extension]

### 8. Customer-facing shared view `/share/[token]`
Minimal, **present-first**, no account. Email-verify gate (email → verification link → cookie). Lands on the Present rendering. Only enabled tabs are visible (scenarios/timeline/investment hidden by default; per-tab visibility set by seller). Role = Viewer/Commenter/Editor. Optional **survey** accept/answer/skip flow; comments if Commenter+. No editing chrome, no internal analytics, no framework, no activity feed. Seller-side visit insights are recorded but never shown to the buyer. [Observed/Public — agent-c §6, §7.8, §7.10]

---

## Component inventory

A small, in-house component library (React 19, no heavy UI kit). Styling: CSS variables + utility classes (design tokens below); headless-a11y patterns hand-rolled or via a minimal primitive set. All components are keyboard-accessible and themeable via tokens. [Fixed stack; Our design]

**Design tokens (`:root` CSS variables):** color (surface, surface-raised, border, text, text-muted, accent, positive, negative, warning, info; light+dark), radius (sm/md/lg), spacing scale (4px base), type scale, shadow (1–3), motion (fast 120ms, base 200ms, slow 320ms; `prefers-reduced-motion` disables). Brand color overridable from Settings → Branding. [Our design]

**Primitives:** Button (primary/secondary/ghost/danger), IconButton, Input, NumberInput (currency/percent/duration-aware), Select, Combobox (autocomplete for formula tokens), Toggle, Checkbox, RadioGroup, SegmentedControl (preset selector: ≤3 buttons, >3 → dropdown [Observed — C02]), Chip/Tag, Badge (active-count), Avatar + AvatarStack (attribution), Tooltip, Popover (the formula-trail "formula bar for humans"), Modal, Drawer, Toast.

**Composite:**
- **Card** (collapsible, nested sections) — base for **UseCaseCard**.
- **UseCaseCard**: header (name + AI sparkle affordance), collapsed = name + total; expanded = input rows, subtotals, plain-language explanation, **DeltaBarChart** (cost/revenue side-by-side with delta connector + % label), attribution avatars, inline **SurveyResponseBox** (Accept/Dismiss + attribution). [Observed/Public — C02]
- **ScenarioSwitcher** (dropdown by name) + **ScenarioCompareTable** (rows = use cases + ROI/payback summary rows, columns = scenarios, cells are navigation). [Observed — C04]
- **TimelineGrid** (Gantt: months × use cases, draggable bars, Net Benefit footer, phase band, month-note popover). [Observed — C05]
- **InvestmentPanel** (recurring + one-time fields, waterfall/payback view, visibility toggle). [Observed — dossier §6]
- **MeasurementTable** (metric → monthly rows, carry-forward, source badge). **ValueSummaryChart** (realized-vs-estimated curves + estimate toggle). **MilestoneList** (grouped, checkbox complete, summary cards). [Observed — C13, C14]
- **FormulaBuilder** (input rows, operator/token Combobox, live preview, plain-language trail, inline validation).
- **ContextPanel** (Account Overview / Transcripts / Additional Context + **ContextQualityMeter** 3-seg). [Observed — C01]
- **AgentPanel** (streamed chat + **ApprovalCard** per action + Undo). [Observed — dossier §9]
- **Tile** + **TileGrid** (responsive resizable) + **TileLibraryModal**. [Observed — C10]
- **ShareModal** (email invite, role select, notify + message, external-link access segmented control, collaborator list). [Observed — C07]
- **CommandPalette** (⌘K: fuzzy actions/navigation/AI). [Our design]
- **PresentDeck** (full-bleed section paging, arrow-key nav, outline jump-list, prospect logo). [Observed — C18]
- **DataTable** (sortable/filterable — case list, user admin). **FilterBar** (chips + active-count badge + saved views).
- **Meters/indicators:** ContextQualityMeter, LevelOfDetailChip (Low/Med/High), StatusPill, GuardrailIndicator (yellow when out-of-band, internal-only). [Observed — dossier §6]
- **EmptyState**, **OnboardingChecklist**, **StreamingSkeleton** (the skeleton-card that fills in). [Our design]

**AI affordances (patterns, rebuilt):** sparkle icon for per-field generation → **suggestion-beside-original** + Accept/Reject; agent **plan → approval-card → undo**; framework **draft → batch review**. [Observed/Public — agent-c §7.2, §7.3, §9]

---

## Business-case builder UX (beating the 2–3 min wait)

**Flow [Observed happy path — agent-c flow 1; streaming = Our design]:**
1. **Create** — from Home "New business case" or (with CRM) an opportunity. Modal: pick opportunity / name it.
2. **Context** — the Canvas opens immediately in a "generating" state; the right-rail **Context tab** is focused. User adds calls / pastes notes / connects opp; **Context Quality Meter** updates live. A "Generate use cases" button (enabled once context is non-empty). [Observed — C01, C19]
3. **Stream** — on generate, **skeleton use-case cards appear instantly** and **fill in one by one** as suggestions arrive (title → benefit → inputs → chart). The user can **edit an already-filled card while later cards still stream**. A subtle "generating N more…" indicator replaces the observed 2–3 min blank spinner. In **MOCK MODE**, the provider streams the same sequence deterministically from seed data so the demo shows the win offline. [Our design — beats agent-c §7.1]
4. **Refine** — inline-edit any input; hover a subtotal/total for the **plain-language formula trail** popover; add use cases from the **library picker** (searchable, property-filtered, multi-select "add"). [Observed — C02, C17]
5. **Model** — set Investment; build Scenarios; set Timeline. Net benefit, ROI, payback recompute live. [Observed — dossier §6]
6. **Deliver** — Share (live link) or Present. Export (PDF/PPTX) is secondary and off the critical path. [Our design]

**Streaming contract:** the generation endpoint returns Server-Sent Events / a `ReadableStream`; the UI appends cards on `card.start`, patches fields on `card.field`, and finalizes on `card.done`. The provider abstraction exposes `streamUseCaseSuggestions(context) → AsyncIterable<Event>`; MOCK MODE yields scripted events with small delays. [Our design]

## Value-framework editor UX

- **Authoring is self-serve.** Any user with framework `edit` creates/edits use cases and formulas; no "contact admin" step. [Open-source extension — beats agent-c §7.4]
- **Formula builder**: typed input rows (Number/Currency/Percentage/Duration/Text with defaults/presets/highlighted flag); a formula Combobox with token autocomplete over named references and an operator palette (`+ − × ÷ ( )`); **live preview** with sample values; **plain-language trail**; inline cycle/validation errors. Non-monetary calcs produce a primary subtotal linkable into monetary calcs with a distribution % (percentages sum to 100 ±0.01). [Observed structure — dossier §6, §12]
- **Global inputs**: edit-once, propagate-by-reference; before save, a **"used by N use cases" impact list** shows what will change. [Observed — dossier §6; impact preview = Our design]
- **ROI guardrails**: admin sets min/max band; out-of-range shows a yellow internal indicator + note, never a hard block, never shown externally. [Observed — dossier §6]
- **Snapshot banner**: editing a template does not retro-update existing cases (deep-copy on instantiate). [Observed — dossier §12]
- **Framework Agent**: chat scoped to the framework; edits write to a **personal draft**; a **Reviews** tab lists pending drafted edits with **batch approve → publish atomically**; single-editor-at-a-time. [Observed/Public — dossier §9]

## Scenario comparison UX

- Scenarios live in the Canvas **Scenarios** section + a **ScenarioSwitcher** in the header. Presets: conservative/moderate/best OR status-quo/competitor/us; ≤3 recommended; contract length fixed across standard scenarios. [Observed — dossier §6]
- **ScenarioCompareTable**: rows = use cases + summary rows (total benefit, ROI, payback); columns = scenarios. **Cells are navigation** — clicking a cell both scrolls to that use case's content AND switches the active scenario (table doubles as a router). [Observed/Public — agent-c §7.5]
- Per-scenario visibility toggle controls whether the buyer sees the Scenarios tab. [Observed — C04]

## Analytics UX

- **Views** (tabs) of **Tiles**; **responsive resizable grid** (our improvement over the fixed 2-col). Drag to reorder and resize; reflows to 1 column on mobile. [Observed structure — C10; resizable = Our design]
- Tile types: line/area/bar/grouped/stacked/pie + sortable table. Per-tile: expand, AI icon, export-image. System vs custom tiles. [Observed — C10]
- **Analytics Agent**: from ⌘K or a docked panel; NL question → **streamed** answer + inline chart/table (multi-turn) → **"Pin as tile"** to a view. Handles pipeline hygiene, use-case win rates, value tracking. Times out gracefully with a partial result + retry. [Observed — C11; streaming/graceful timeout = Our design]
- Ships with a **seeded default view** (portfolio benefit, win-rate by use case, realized-vs-promised) so analytics is non-empty in the demo. Underlying approach: value schema + tile pack (+ optional text-to-SQL), not a bespoke BI engine. [Open-source extension — dossier §14]

## Value-realization UX (estimate vs actual)

- **Conversion**: a single explicit action turns projection calcs into time-series Improvement Metrics (baseline stays constant, "after" becomes a monthly metric, inputs auto-rename e.g. "Expected Tickets/Day (After)" → "Measured Tickets/Day"). One-way; a confirm dialog spells out the transform and the renames before committing. [Observed/Public — dossier §8]
- **MeasurementTable**: each metric expands to a scrollable list of month rows (`YYYY-MM`), editable; **carry-forward** fills subsequent months until changed; **live recalc** of realized benefit; a **source badge** (manual / warehouse-synced / customer-reported). [Observed — C13]
- **ValueSummaryChart**: realized benefit curve with an optional **estimated-value overlay** (toggle framed as a narrative choice); total realized-to-date; per-use-case breakdown. Estimate-vs-actual is nearly free because the same input object carries both modes. [Observed/Public — dossier §8, agent-c §8]
- **Milestones**: grouped global-then-use-case; fields Name/Start/Planned-End/End/Related use cases; checkbox quick-complete; progress + delayed summary cards; annotate *why* the curve moved. [Observed — C14]

## Settings / Admin UX

- **Users & Roles**: table (avatar+name, email, role, teams, status, integration status); invite modal (email, role, teams); row actions pause/resume/remove. Roles surfaced as the **layered RBAC** from the security spec (owner/admin/manager/member/viewer/guest) rather than the observed coarse two-tier, plus per-object share roles. [Observed table — C15; layered RBAC = Our design]
- **Integrations**: connect CRM, call recorders, warehouse (in + out), Slack; **Add MCP Server** with auth None/API-key/OAuth2 (BYOM admin-only, SSRF-guarded per security spec). [Observed — C15/§E; extensions per Spec on API/MCP]
- **Auth & Security**: password+MFA, SSO (OIDC/SAML), SCIM. [Observed — dossier §15]
- **Branding**: self-serve logo/colors + slide-template editor (no support gate — our improvement). [Open-source extension — beats agent-c §7.3]
- **Data & Export**: warehouse export jobs + schedule AND direct **CSV/JSON download** (the observed product only syncs to a warehouse; we add file export). [Observed sync — dossier §11; CSV/JSON = Our design]

## Customer-facing shared view UX (minimal, present-first)

- `/share/[token]`: **email-verify gate** (email → link → cookie), then the **Present rendering** of the case — same component tree as internal Present mode, stripped of editing chrome. [Observed/Public — agent-c §6]
- Only enabled tabs render (progressive external disclosure: scenarios/timeline/investment hidden by default). [Observed — §7.8]
- Roles: **Viewer** (read), **Commenter** (read + comment), **Editor** (limited input edits). [Observed — C07]
- **Survey accept/dismiss/skip**: inputs grouped in buckets; the buyer answers selectively, adds comments, skips freely; submit. Never auto-applied on the seller side — responses arrive as **accept-with-attribution / dismiss** boxes, with a **batch-accept** option (our reduction of the observed manual load). [Observed flow — C08; batch accept = Our design]
- No login, no internal analytics, no framework, no activity feed exposed. Visit insights are seller-side only. [Observed — §6]

## Present mode

- **One object, two modes** — Edit and Present are a toggle on the same case, not a separate export. [Observed/Public — agent-c §7.6]
- **PresentDeck**: full-bleed section paging; **arrow-key / space** nav; a **hamburger outline** with jump links; title "slide" carries the prospect logo; editors get a "back to editing" affordance. [Observed — C18]
- Internal Present at `/cases/[id]/present`; external Present is the default landing of `/share/[token]`. Both render deterministically client-side (instant), which is the web-first replacement for a 30s deck export. [Observed present + Our web-first default]

## Mobile / responsive considerations

[Our design — the observed product has no documented mobile behavior; agent-c §10 Unknown.]
- **Breakpoints:** mobile `<640`, tablet `640–1024`, desktop `>1024`.
- **Left nav rail** collapses to icons on tablet and to a bottom sheet / hamburger on mobile.
- **Right rail** (Context/AI/Comments/Activity) becomes a bottom-sheet drawer on mobile, toggled from a FAB.
- **Case Canvas** is single-column on mobile; sub-nav becomes a horizontally scrollable chip strip.
- **ScenarioCompareTable** and **TimelineGrid** wrap in an `overflow-x:auto` container — the page body never scrolls horizontally.
- **TileGrid** reflows to 1 column.
- **Present/Shared view** is the most mobile-critical path (CFOs open links on phones): it is designed mobile-first, tap-to-advance + swipe, large type, no editing chrome.
- Edit-heavy flows (formula builder) are usable but optimized for ≥768px; on phones they degrade to read + comment + approve.

## Empty states and onboarding (for the demo)

[Our design — the seeded demo must feel alive offline.]
- **Seed** provides one workspace with: a small value framework (3–5 use cases, global inputs, one guardrail), 2–3 accounts/opportunities, 1 fully-built sample business case with scenarios+timeline+investment, 1 case already in **realization** with a few months of measurements, and a **default analytics view** with populated tiles. All deterministic. [Our design]
- **First-run onboarding**: a dismissible **OnboardingChecklist** in the corner: (1) Explore the sample case, (2) Add context and stream use cases, (3) Build a scenario, (4) Share a live link, (5) Present. Each item deep-links to the relevant screen. [Our design]
- **Empty states** per screen: Home ("Create your first business case" + "or open the sample"), Framework ("Author a use case" + template starter), Analytics ("Ask the analytics agent" prompt), Realization ("Convert a won case to start tracking"). Each empty state includes one primary CTA and one secondary link to the seeded example. [Our design]
- **MOCK MODE banner**: a subtle chip "AI running in offline mock mode" when no `ANTHROPIC_API_KEY`, so demo watchers know generation is deterministic. [Our design]

## Accessibility basics

[Our design — WCAG 2.1 AA targets.]
- **Keyboard**: every interactive element reachable and operable by keyboard; visible focus rings; logical tab order; ⌘K palette and arrow-key present-nav documented. Modals/drawers trap focus and restore it on close; `Esc` closes.
- **Semantics/ARIA**: landmark regions (nav/main/complementary); tables use real `<table>` semantics; charts have an accessible text/table fallback and `aria-label` summaries; live-streaming regions use `aria-live="polite"` so screen readers announce arriving use-case cards; approval cards announce their action.
- **Color/contrast**: 4.5:1 text contrast in light and dark; never encode state by color alone — guardrail/positive/negative also carry icon+label; the delta bar shows a numeric % not just color.
- **Motion**: `prefers-reduced-motion` disables streaming/skeleton animation and transitions.
- **Forms**: labels tied to inputs; inline errors linked via `aria-describedby`; number inputs announce unit (currency/percent/duration).
- **Targets**: ≥44px touch targets on mobile.

---

## System requirements

- Single Next.js 15 app renders all screens; Server Components for data-heavy reads, Client Components for the Canvas, agent panels, formula builder, and charts. [Fixed stack]
- Charts via a lightweight approach (hand-rolled SVG or a small charting lib without heavy kit lock-in); all chart types in the tile set + delta bars + Gantt + value curves. [Our design]
- Streaming generation via `ReadableStream`/SSE from route handlers; provider abstraction with MOCK MODE default. [Fixed stack]
- Present/Shared render deterministically client-side; PDF via client render, PPTX via background job. [Our design]
- Command palette, keyboard nav, and theming are app-global. [Our design]

## Data model implications

The UX assumes the entities in dossier §12 (no new tables required beyond those specs). Specifically the UI reads/writes:
- `BusinessCase` with `mode`/status derived from CRM stage; one row of `Scenario` set incl. baseline + alternatives + one `ValueRealizationScenario`. [Observed — dossier §12]
- `UseCaseCard` as a **deep-copy snapshot** of a template (`template_version_ref`); the snapshot banner depends on this. [Observed — dossier §12]
- `Input` with `mode ∈ {constant, timeseries}` + `Measurement` children — the estimate/actual toggle and value-summary overlay read both. [Observed — dossier §8, §12]
- `GlobalInput` referenced by calcs — the "used by N" impact preview reads the reference count. [Observed]
- `Comment`, `SharedLink` (+ token, role, email-verify), `AgentConversation`/`AgentAction`, `AuditLog` (Activity tab). [Observed/Inferred — dossier §12]
- UI-state that is client-only (collapsed sections, active anchor, tile layout) persists per-user; **tile grid layout** needs a per-user `layout` JSON on the view (Postgres-portable JSON column). [Our design]
- Keep Prisma types portable: use `String`/`Int`/`Float`/`DateTime`/`Json`; no SQLite-only features; document the Postgres switch (JSON, RLS backstop) in the schema. [Fixed stack]

## API implications

- REST route handlers back every screen: `GET/POST /api/cases`, `/api/cases/[id]`, `/api/cases/[id]/scenarios`, `/api/cases/[id]/generate` (streaming), `/api/framework/use-cases`, `/api/framework/global-inputs`, `/api/analytics/views`, `/api/analytics/query` (streaming), `/api/realization/[id]/measurements`, `/api/share/[token]`, `/api/settings/*`. [Fixed stack]
- All mutations accept `Idempotency-Key`; errors as RFC 9457 problem+json; cursor pagination on lists. [Our design — dossier §10]
- MCP server (`/api/mcp`) exposes the same operations as tools so the Case Agent and Analytics Agent are thin clients over it; agents execute **as the invoking user** with that user's ACLs; high-impact tools excluded from autonomous reach. [Observed MCP-first + Our design — dossier §9, §10]
- The streaming generate endpoints are the load-bearing UX API (they beat the 2–3 min wait). [Our design]

## Test plan

**Vitest unit/component:**
- FormulaBuilder: token autocomplete, live preview correctness, cycle detection, non-monetary distribution sums to 100.
- ScenarioCompareTable: cell click switches scenario AND scrolls to content.
- MeasurementTable: carry-forward fill, live recalc, source badge.
- ValueSummaryChart: realized-vs-estimated overlay toggle.
- StreamingSkeleton: cards append on `card.start`, patch on `card.field`, finalize on `card.done`; editable while streaming.
- ShareModal + progressive disclosure: hidden tabs never render in `/share`.
- SurveyResponseBox: accept-with-attribution and batch-accept; never auto-apply.
- RBAC: viewer/commenter/editor gating on share view; formula edit requires `edit`.
- Guardrail indicator shows internally, hidden externally.
**Provider MOCK MODE:** deterministic streamed suggestions; snapshot the event sequence.
**Accessibility:** automated axe checks on each core screen; keyboard-only path through builder → share → present; `aria-live` announces streamed cards; reduced-motion disables animation.
**Responsive:** no horizontal body scroll at 375/768/1440; nav/rail collapse correctly; present-mode swipe on mobile.
**E2E happy path (seeded):** empty home → onboarding → open sample → add context → stream use cases → build scenario → share link → present; realization: convert → enter measurements → view summary.
**Determinism:** seed produces identical IDs/values across runs.

## Risks

- **Streaming complexity** may regress on slow providers; mitigate with MOCK MODE parity and a hard fallback to a progress list if the stream stalls. [Our design]
- **Single-canvas** page can get heavy with many use cases; virtualize the card list and lazy-render below-the-fold sections. [Our design]
- **Self-serve formula editing** raises the safe-eval bar; the restricted-AST sandbox (security spec) is a hard dependency, not optional. [Our design]
- **Responsive formula builder** is genuinely hard on phones; we scope phones to read/comment/approve and accept that as a deliberate limitation. [Our design]
- **Chart accessibility** (Gantt, value curves) needs text/table fallbacks or it fails AA; budget for it. [Our design]
- **Observed layout is [Unknown] in places** (home format, formula-builder UI, mobile) — we design originally and flag those as our choices, not reconstructions. [Unknown — agent-c §10]

## Dependencies

- Data model + Prisma schema (Spec on data model) — entities in §12.
- API + MCP surface (Spec on API/MCP) — streaming endpoints + tool schemas.
- Security (Spec on security) — safe-eval sandbox, layered RBAC, share-token email-verify, agent draft→approve, SSRF for BYOM.
- AI provider abstraction + MOCK MODE (fixed stack) — streaming interface.
- Seed script (fixed stack) — populates every empty state.

## MVP version

- Case list + Case Canvas (Edit) with streaming use-case cards, inline edit, formula-trail popover.
- Formula builder (self-serve), framework library, global inputs with impact preview, ROI guardrail indicator.
- Scenarios (compare table as router) + Investment + Timeline with live recalc.
- Share (live link + email-verify) + Present mode (one object, two modes) + progressive external disclosure + survey accept/dismiss.
- Realization: convert, measurements, value-summary overlay, milestones.
- Analytics: seeded default view + tiles + NL agent (streamed) + pin-as-tile.
- Settings: users/roles, integrations stubs, branding (self-serve), CSV/JSON export.
- Command palette, keyboard nav, dark mode, AA accessibility basics, responsive collapse, onboarding checklist + empty states, MOCK MODE banner.

## Ambitious version

- Case Agent full plan→approval→undo over MCP; Framework Agent draft→batch-review→publish.
- Warehouse-synced measurements with source badges + `(account, metric, period)` view UI.
- Resizable/savable tile layouts; per-tile AI; text-to-SQL analytics.
- Real-time multi-user presence + live cursors on the canvas and comments.
- PPTX background-job export with status chip; Seismic push.
- Full layered RBAC UI (owner→guest) + object-level ACL editor in Share.
- Present-mode session insights dashboard (visit tracking) seller-side.

## Open-source extension opportunities

- **Self-serve everything** (formulas, branding, templates, tiles) as a first-class OSS differentiator vs the observed support-gated model. [Open-source extension]
- **Framework-as-code** view: export/import the value framework as diffable YAML/JSON, with a Git-friendly editor mode. [Open-source extension — dossier §16]
- **Theming/white-label** from Settings → Branding so agencies stand up client-branded single-tenant instances. [Open-source extension — dossier §4]
- **Pluggable chart pack** and **community tile library** over the open value schema. [Open-source extension — dossier §14]
- **Offline-first MOCK MODE demo** as the canonical onboarding, runnable with zero keys — a distribution advantage a closed SaaS cannot ship. [Our design]
- **CSV/JSON + file export** and a Metabase/Superset dashboard pack instead of forcing a cloud warehouse. [Open-source extension — dossier §11, §14]
