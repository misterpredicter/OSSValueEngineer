# OpenValue — UI/UX Specification (as-built)

This documents the interface that actually ships in the repo, read from
`src/app/(internal)/**` and `src/components/**`, not from the specs. Where the code
diverges from the blueprint it is called out. Where a screen is an intentional MVP
stub, it says so (blueprint §B.10). Evidence tags mark claims about category/product
behaviour: `[Observed/Public]`, `[Inferred]`, `[Our design]`, `[Open-source extension]`.

## 0. Design stance: original, clean-room, generic tokens

The UI is an original design. It is not a visual copy of the reference platform or any other value-selling
product; there is no brand mimicry, no borrowed logo, iconography, or layout signature.
`[Our design]`

Concretely, as built:

- **Generic design tokens.** Everything renders off CSS custom properties defined in
 `src/app/globals.css` (`--ov-space-*`, `--ov-radius-*`, `--ov-text-*`, `--ov-accent-*`,
 `--ov-border`, `--ov-surface`, `--ov-bg`). The accent is a plain teal
 (`--ov-accent-600: #0f7d6f`), chosen to be recognisably *not* any incumbent's brand color.
- **Icons are single glyphs**, not a licensed icon set: the nav rail uses `▦ ◆ ▲ ▤ ⚙`,
 provenance/assumption markers use `◆ ⚑ ⚠`. `[Our design]`
- **Light theme only.** There is no `prefers-color-scheme` / dark-mode branch in
 `globals.css`; the palette is a single light set.
- **Polish level: functional, low-chrome.** Components are styled with inline `style`
 objects over the tokens rather than a utility framework. There are no animations beyond
 the one `scrollIntoView({ behavior: "smooth" })` in the case canvas and CSS transitions
 inherited from defaults. This is a working reference UI, not a pixel-finished product
 surface — spacing and type are consistent, but there is no illustration, empty-state art
 beyond a glyph, or motion design.

## 1. Information architecture and navigation

### 1.1 Route map (as built)

Internal (authenticated) routes live under the `(internal)` route group:

| Route | Screen | Source |
|---|---|---|
| `/` | Case list (authed home) | `src/app/(internal)/page.tsx` |
| `/cases/[id]` | Case Canvas (edit) | `src/app/(internal)/cases/[id]/page.tsx` |
| `/cases/[id]/present` | Internal Present deck (full screen) | `.../present/page.tsx` |
| `/cases/[id]/realization` | Case realization canvas | `.../realization/page.tsx` |
| `/framework` | Framework library | `src/app/(internal)/framework/page.tsx` |
| `/framework/use-cases/[id]` | Use-case editor + FormulaBuilder | `.../use-cases/[id]/page.tsx` |
| `/framework/global-inputs` | Global inputs manager | `.../global-inputs/page.tsx` |
| `/framework/guardrail` | ROI guardrail editor | `.../guardrail/page.tsx` |
| `/realization` | Portfolio realization roll-up | `src/app/(internal)/realization/page.tsx` |
| `/analytics` | Analytics view (tiled) | `src/app/(internal)/analytics/page.tsx` |
| `/settings` | Admin landing | `src/app/(internal)/settings/page.tsx` |
| `/settings/integrations` | Connected CRM/warehouse | `.../integrations/page.tsx` |
| `/settings/sync-runs` | Sync-run history | `.../sync-runs/page.tsx` |
| `/settings/byom` | BYOM MCP servers | `.../byom/page.tsx` |
| `/settings/audit` | Hash-chained audit log | `.../audit/page.tsx` |

External (no account, token-scoped):

| Route | Screen | Source |
|---|---|---|
| `/share/[token]` | External present view (buyer) | `src/app/share/[token]/page.tsx` |
| `/login` | Sign-in | `src/app/login/**` |

### 1.2 Primary navigation

The persistent left nav rail is `AppShell` (`src/components/shared/AppShell.tsx`) with the
set from `internalNav()`:

```
OpenValue
 ▦ Cases → /
 ◆ Framework → /framework
 ▲ Realization → /realization
 ▤ Analytics → /analytics
 ⚙ Settings → /settings
```

It is a fixed 208px column (max `40vw`) of plain `<a>` links — real page loads, no client
router state — with the active item flagged via `aria-current="page"` and an accent-tinted
background. A top header slot (`headerRight`) carries the mock-mode badge.

**Global shell (as-built):** `(internal)/layout.tsx` wraps every authed route in `InternalShell`,
which renders the persistent left nav rail (`AppShell`) with the active item derived from the
path. Present mode (`/cases/<id>/present`) opts out so the pitch deck is full-bleed. Settings
nests its own sub-nav (`settings/layout.tsx`) inside the rail. (An earlier build self-wrapped only
the two case screens and left Framework/Realization/Analytics/Settings without a rail; centralizing
the layout closed that dead-end.)

## 2. Core screens

### 2.1 Case list / home (`/`)

Server Component (`force-dynamic`). Builds the `AuthContext`, lists the workspace's business
cases via `listBusinessCases`, and pulls a headline ROI per case through `getCaseView`. Renders
a table: **Name** (link to the canvas), **Status** (a lifecycle `Badge` — draft/editing/saved/
shared/closed_won/realization_active, color-toned), **Annual benefit**, **ROI** (`×`). The
"New business case" button is present but `disabled` (case creation is deferred to the framework
editor path). Empty state shows an `EmptyState` plus the `OnboardingChecklist`. Unauthenticated
state renders a "Sign in to continue" empty state that points at `OPENVALUE_DEV_AUTOLOGIN=1` for
the offline demo.

`OnboardingChecklist` is a dismissible first-run card with deep-link steps (explore sample case
→ add context/stream use cases → build scenario → share → present). Client island; dismissal is
local only.

### 2.2 Case Canvas (`/cases/[id]`)

The center of the product. `CaseCanvas` (`src/components/case/CaseCanvas.tsx`) is a single
scrollable client island holding two pieces of state: the active scenario id and a `mode`
(`edit` | `present`). All numbers are precomputed server-side in the `CaseView`; switching
scenarios re-renders instantly with no client math.

Layout in edit mode:

- **Header:** case name + account name; a `ScenarioSwitcher` dropdown; **Present** and
 **Share** buttons.
- **ROI header** (`RoiHeader`): a row of `StatTile`s — Annual benefit, Annual investment
 (with a `+ X one-time` hint), ROI (carries the guardrail chip), Payback. Values come from
 `scenario.valuation`; nothing is recomputed in the browser.
- **Two-column body:** a `minmax(0,1fr) 280px` grid.
 - Left column: **Use cases** section (a `UseCaseCardView` per card), then a **Scenarios**
 section (the `ScenarioCompareTable`, only shown when >1 scenario), then an **Investment**
 section (`InvestmentPanel`).
 - Right rail: **Deal context** (`DealContextRail`).
- **Share modal** mounted but closed until invoked.

#### Use-case card (`UseCaseCardView`)

One card per use case. Title carries a category `Badge` (cost=accent, revenue=success,
risk=warning); the card's annual benefit sits in the actions slot. Body: an input breakdown
grid (display name + formatted value; a `◆` marker for global inputs, a `⚑` marker for
assumptions with the source in a title tooltip), then subtotal rows and bold total rows. Each
subtotal/total value is wrapped in a **FormulaTrail** popover. A formula-eval error renders a
`role="alert"` line. In `external` mode the input rows and subtotals are suppressed — only the
totals (the "value story") remain. `[Our design]`

#### Scenario compare table as a router

`ScenarioCompareTable` is the key interaction pattern. Rows are use cases (aligned across
scenarios by card name; a card missing from a scenario shows `—`) plus three summary rows
(Total annual benefit, ROI, Payback). Columns are scenarios; the active column is accent-tinted
and `aria-current`. **Every cell is a `<button>`**: clicking a cell switches the active scenario
*and*, for a use-case cell, calls back into the canvas to `scrollIntoView` the matching card
(deferred one frame so the newly-active scenario's cards mount first). So the compare table
doubles as navigation, not just a static grid. Wrapped in an `overflow-x:auto` container so the
page body never scrolls sideways.

#### Formula trail popover

`FormulaTrail` is a hover/focus popover exposing the plain-language derivation of a computed
number (pre-rendered server-side by the formula layer's `renderPlainLanguage`). The anchor is a
real `<button>` with a dotted underline and `cursor: help`; the popover is `role="tooltip"`
wired via `aria-describedby`, opens on focus as well as hover (keyboard-reachable), and shows an
optional bold label + the trail text. This is the "defend the number to a CFO" affordance.
`[Our design]`

#### Investment panel

`InvestmentPanel` renders fee rows × contract-year columns (year count = the widest fee's
`yearValuesMinor`), each fee tagged recurring/one-time, with per-year column totals and a grand
total in the footer. Read-only render of the stored investment (editing lands via the service
layer in a later increment). Internal only — omitted from the external present shell.

#### Deal-context rail

`DealContextRail` is a read-only right rail: account, industry, opportunity, stage, amount, and
a lifecycle `Badge`. A standalone case (no linked opportunity) shows a "This is a standalone
business case" note. Internal only.

### 2.3 Present mode

Two entry points, one component:

- **Toggle:** the Present button in the canvas flips `mode` to `present`, rendering `PresentDeck`
 in place of the edit layout (Present is a *mode*, not an export).
- **Route:** `/cases/[id]/present` renders `CasePresent`, a full-screen wrapper (no app shell)
 with a scenario switcher above the same deck.

`PresentDeck` (`src/components/case/PresentDeck.tsx`) is full-bleed linear slide paging: a title
header with an outline jump-list of slide buttons, a centered slide body, and a prev/next footer
with a live `n / count` region. Keyboard nav: `→`/`Space`/`PageDown` next, `←`/`PageUp` prev,
`Home`/`End` jump, `Esc` exits (internal only). Slides come from `internalSlides(view, scenario)`.

The same `PresentDeck` component tree is reused by the external `/share` view with redacted
slides and no `onExit` — one deck, different data and chrome.

### 2.4 External share view (`/share/[token]`)

`ExternalPresent` (`src/components/case/ExternalPresent.tsx`) is the buyer-facing surface:
present-first, **no account, no internal chrome**. The route builds no `AuthContext` and loads
no internal service data. Flow (phases `gate → loading → ready → error`):

1. **Email gate** — a single email field; submitting `POST`s to `/api/share/{token}/verify`
 (the email-verify **stub**, blueprint §B.10).
2. On success, loads the redacted DTO from `GET /api/share/{token}/present`.
3. Renders `PresentDeck` with `externalSlides(view)`.

If the endpoints are not live it degrades to a locked "This shared case isn't available" empty
state rather than exposing anything. There is no ShareModal, scenario switcher, edit affordance,
guardrail chip, investment breakdown, or provenance on this surface — the guardrail chip itself
short-circuits to `null` when `external` (defense in depth, see §3.4).

### 2.5 Share modal (internal)

`ShareModal` (`src/components/case/ShareModal.tsx`) is the internal sharing chrome, mounted only
in edit mode. Three tabs (progressive disclosure):

- **Invite** — email + role (Viewer/Commenter); note that the buyer verifies email, no account.
- **Link** — access level (Present read-only / Present + comment) and a "Create live link"
 button that `POST`s to `/api/v1/business-cases/{id}/share` (with an `Idempotency-Key`) and
 shows the copyable `/share/{token}` URL. Degrades to a graceful error if the endpoint isn't
 live.
- **Buyer sees** — checkboxes to reveal Scenarios / Investment detail (value story always shown).

### 2.6 Framework library (`/framework`)

`FrameworkLibrary` (`src/components/framework/FrameworkLibrary.tsx`): a searchable, property-
filtered grid of use-case templates. Text search over name/description; property-value filter
chips (`aria-pressed` toggle buttons, pill-shaped) that AND-combine. Each result is a `Card`
linking to the editor, showing category badge, description, and an `inputs / totals / v<version>`
footer. Pure client filtering over server-loaded data. The page footer links to Global inputs
and ROI guardrail.

### 2.7 Use-case editor + FormulaBuilder (`/framework/use-cases/[id]`)

`UseCaseEditor` composes: a **snapshot-semantics banner** (`role="note"` — editing a template
updates the library only and does not retro-mutate cases already built from it, except linked
global inputs which propagate by reference; this is load-bearing UX), metadata (name / category /
description), property tag toggles, and the embedded `FormulaBuilder`. `canEdit` gates authoring;
read-only renders disabled fields.

`FormulaBuilder` (`src/components/formula/FormulaBuilder.tsx`) is the calculation authoring
composite:

- **Inputs** card: typed rows (ref name, display, type ∈ Number/Currency/Percentage/Duration/
 Text, sample value, distribution %).
- **Insert reference** combobox: a search box over a ref catalog (local inputs/subtotals/totals +
 workspace globals); suggestions are kind-badged (`input`/`subtotal`/`total`/`global`) and
 insert into the currently-focused formula field.
- **Subtotals** and **Totals** cards: ref name, name, formula source with inline parse error and
 a "reads: …" rendered-AST hint.
- **Live preview**: derived values computed with the real evaluator over sample values, or a
 `role="alert"` error.
- **Issues**: dependency cycle path and per-ref validation issues.
- **Distribution status**: whether distribution percentages sum to 100%.

All logic lives in `builderModel.ts`; the component is the view over it. Calculations are stored
as ASTs (a "stored as AST" badge sits next to the Calculation heading).

Sibling framework screens: **Global inputs manager** (`GlobalInputsManager`) and **ROI guardrail
editor** (`RoiGuardrailEditor`, min/max ROI band; authoring is self-serve for anyone with `edit`,
no admin gate).

### 2.8 Realization

**Portfolio roll-up (`/realization`):** a `Table` of every case in active realization —
use-case count, realized-to-date, estimated-to-date, and an attainment `Badge` (≥100% success,
else warning) — with a header line of workspace totals. Rows link to the case realization canvas.

**Case realization canvas (`/cases/[id]/realization`):** composes the CA7 pieces top-to-bottom:

- **Value summary** (`ValueSummaryChart`): three stat tiles (Realized / Estimated / Attainment),
 a cumulative benefit-over-time line chart with a toggleable estimated (promised) overlay, and a
 per-use-case realized-vs-estimated bar chart. Charts are Recharts; all figures come from the
 server roll-up in minor units and are only formatted here.
- **Use cases** list: each card shows a `tracking` badge if converted, a `ConvertButton` if it
 has a convertible calc, or a `no calc` badge.
- **Measurements** (`MeasurementTable`): tracked metrics (rows) × elapsed months (columns).
 Cells are inline-editable (click → input, Enter/blur commits via a server action, Esc cancels).
 Months with no measurement show the **carry-forward** value (most recent prior) in muted
 italic; carry-forward is computed client-side for *display only* — the authoritative figure is
 the server roll-up. Each real cell carries a source badge (manual/csv/warehouse/customer_
 reported). A collapsible **Import CSV** box accepts `calcInputId,month,value` rows.
- **Milestones** (`MilestoneList`): planned-vs-actual, grouped Rollout (global) then Use cases.
 A checkbox toggles completion (defaults actual to planned end); complete rows show an on-time /
 late badge.

**Conversion (`ConversionDialog`):** the one-way estimate→actual gate. A modal that spells out
exactly what an irreversible convert does — freeze the driver input as an immutable baseline,
create a `<driver> (actual)` improvement metric that measurements attach to, flip the calc to
tracking mode — and surfaces a service-layer rejection if already converted. Carries a `one-way`
warning badge.

### 2.9 Analytics (`/analytics`)

`AnalyticsView` (`src/components/analytics/AnalyticsView.tsx`) is a data-driven tile renderer. It
walks a `ViewConfig`'s tiles, binds each to a dataset (`summaries` / `pipeline` / `useCases` from
`getAnalyticsDataset`), and renders a chart or table inside a `Tile`. Each tile has an **Expand**
action opening it full-size in a `Modal`. The seeded default view (`DEFAULT_ANALYTICS_VIEW`) ships
these tiles: Annual benefit by account (bar), Pipeline value by stage (bar), Win rate by use case
(grouped bar), Realized vs. promised (grouped bar), Benefit mix by use case (pie), and a Business
cases table.

**Deferred / stub:** a **Tile library** drawer offers "Create custom tile — ask a question of
your data in natural language," rendered as a dashed **"Coming soon"** row with a disabled
"Describe a custom tile" button. The NL text-to-SQL analytics agent is **not shipped in the MVP**
(blueprint §B.10: analytics is real/seeded, the NL agent is deferred). This is honestly labeled
in the UI itself.

### 2.10 Settings / admin

A utilitarian admin console (not the seller workspace), with its own left sub-nav
(`settings/layout.tsx`):

- **Integrations** (`/settings/integrations`): read-only `Table` of connected CRM/warehouse
 integrations — connector, kind, status, secret presence ("•••• set" / "—", the secret is
 never fetched), cadence. All connectors are **mock** in the MVP (blueprint §B.10).
- **Sync runs** (`/settings/sync-runs`): run history — connector, kind, status, rows read/
 applied/rejected, and aggregated per-row reject reasons (`wrong-type×N`, etc.).
- **BYOM servers** (`/settings/byom`): register bring-your-own-MCP servers (SSRF-validated,
 admin-only, calls disabled by default; form is `ByomForm.tsx`).
- **Audit log** (`/settings/audit`): admin-gated (`can(ctx, "admin")`) read-only viewer of the
 append-only, per-workspace **hash-chained** `AuditEvent` stream (seq, action, object, outcome,
 surface; 100 most recent), with a "hash-chained" badge.

### 2.11 Agent chat panel + approval card

Two components implement the Value Engineer agent loop:

- `AgentChatPanel` (`src/components/agent/AgentChatPanel.tsx`): a right-dock chat — message
 stream, an intent `Select` (draft case / suggest use cases / fill inputs / draft hypothesis /
 explain), a composer, a **provider indicator** (`Mock mode — offline` vs `Provider: …`), a
 **pending-changes** badge, and an **Undo** control. It drives `/api/agent/sessions/{id}/
 messages`, renders staged `ApprovalCard`s from the response, and posts approve/reject to
 `/api/agent/changes/{id}/{action}` and undo to `/api/agent/sessions/{id}/undo`. Purely
 fetch-driven; no direct mutations.
- `ApprovalCard` (`src/components/agent/ApprovalCard.tsx`): one staged `ProposedChange` — a
 `kind` title, a before→after diff (struck-through before → bold after per key), provenance
 chips (path, value, `⚑ assumption` flag, source), guardrail `warnings` (`role="alert"`), and
 Approve/Reject buttons. After a decision it shows a status badge instead of buttons. Approval is
 a non-bypassable server call, never a client mutation.

**Wiring (as-built):** the AgentChatPanel is docked into the Case Canvas rail via
`CaseAgentPanel` (collapsed by default; opening it lazily starts an agent session through
`POST /api/agent/sessions`, so no session is created until the user asks for the assistant). The
draft→approve→undo loop runs end-to-end from that panel against the seeded case, mock-backed and
offline. (An earlier build had the component and `/api/agent/*` endpoints tested but unmounted;
that gap is now closed.)

## 3. Key interaction patterns (cross-cutting)

### 3.1 Scenario compare table as router
See §2.2. Cells are buttons; a click both switches scenario and scrolls to the card. This is the
primary way scenarios and cards are cross-navigated, alongside the header `ScenarioSwitcher`
dropdown.

### 3.2 Formula trail popover
See §2.2. Hover/focus popover with the server-rendered plain-language derivation, keyboard-
reachable, `role="tooltip"`.

### 3.3 Draft → approve → undo agent loop
See §2.11. The agent never writes directly: it stages `ProposedChange`s that the reviewer
approves or rejects on an `ApprovalCard`, with a session-level Undo. The provider indicator makes
mock-vs-real provenance always visible.

### 3.4 Guardrail chip is internal-only
`GuardrailChip` (`src/components/case/GuardrailChip.tsx`) is a yellow warning `Badge`
("⚠ Outside guardrail", with the band and actual ROI in a tooltip) shown internally when case ROI
falls outside the admin min/max band. It is **never a hard block** and **never shown to a buyer**:
it returns `null` when `external` is true (belt-and-braces, even though the `/share` surface never
passes the flag) or when not flagged. State is not encoded by color alone (icon + text label) for
accessibility. This enforces blueprint rule R6 at the component boundary.

### 3.5 Mock-mode indicator
`MockModeBanner` sits in the app-shell header on the case screens: an accent "AI: Anthropic" badge
when keyed, else a neutral "Mock mode — offline" badge. The same mock-vs-real signal appears
inside the agent panel's provider indicator, so offline demo runs are always self-evident.

## 4. Component library

### 4.1 Frozen UI primitives (`src/components/ui`)

The barrel (`src/components/ui/index.ts`) exports the frozen primitive set that everything else
builds on: `Button`, `Input`, `Select`, `Card`, `Table`, `Tabs`, `Modal`, `Badge`, `EmptyState`
(plus their prop types; `Table` exports `TableColumn`, `Badge` exports `BadgeTone`). These are
the only base UI atoms; higher layers compose over them and add no competing primitives.

### 4.2 Composites (by domain)

- **shared** (`src/components/shared`): `AppShell` (+ `internalNav`), `StatTile`,
 `MockModeBanner`.
- **case** (`src/components/case`): `CaseCanvas`, `RoiHeader`, `UseCaseCardView`,
 `ScenarioSwitcher`, `ScenarioCompareTable`, `InvestmentPanel`, `DealContextRail`, `ShareModal`,
 `PresentDeck`, `CasePresent`, `ExternalPresent`, `GuardrailChip`, `FormulaTrail`,
 `OnboardingChecklist`, plus `slides.tsx` (internal/external slide builders).
- **formula** (`src/components/formula`): `FormulaBuilder` over `builderModel.ts`.
- **framework** (`src/components/framework`): `FrameworkLibrary`, `UseCaseEditor`,
 `GlobalInputsManager`, `RoiGuardrailEditor`.
- **realization** (`src/components/realization`): `MeasurementTable`, `ValueSummaryChart`,
 `MilestoneList`, `ConversionDialog`, `ConvertButton`.
- **analytics** (`src/components/analytics`): `AnalyticsView`, `TileGrid`, `Tile`, `ChartTile`,
 `TableTile`, with `viewConfig.ts` and `palette.ts`.
- **agent** (`src/components/agent`): `AgentChatPanel`, `ApprovalCard` (built, not yet mounted).

### 4.3 Styling and tokens

All styling is inline `style` objects referencing the `--ov-*` tokens in `globals.css`; there is
no CSS-in-JS runtime and no utility framework. `StatTile` and `Card` are examples of composites
that add zero new primitives — they are pure token-driven layouts. Money is always rendered
through `@/lib/money` `formatMoney` from minor units; the browser never does valuation math.

## 5. Shipped vs deferred (UI-facing summary)

| Surface | Status | Notes |
|---|---|---|
| Case list, Case Canvas (edit) | **Shipped** | Full two-column canvas, scenario router, formula trails. |
| Present mode (toggle + route) | **Shipped** | One `PresentDeck`, keyboard nav. |
| External share view | **Shipped** over a **stubbed** email-verify | `/api/share/{token}/verify` is the stub (§B.10). |
| Share modal | **Shipped** | Degrades gracefully if share endpoint absent. |
| Framework library, use-case editor, FormulaBuilder, global inputs, guardrail | **Shipped** | AST authoring, live preview, validation. |
| Realization (portfolio + case: summary, measurements, milestones, conversion) | **Shipped** | Carry-forward is display-only; server roll-up authoritative. |
| Analytics tiled view | **Shipped (seeded)** | Default view + 6 tiles from real datasets. |
| Analytics NL "custom tile" | **Deferred stub** | "Coming soon", disabled button — no text-to-SQL agent. |
| Settings (integrations / sync-runs / BYOM / audit) | **Shipped** | Connectors are **mock**; audit is hash-chained real. |
| Agent chat panel + approval card | **Built, not wired** | Components + `/api/agent/*` exist and are tested; no page mounts the panel. |
| Global nav rail coverage | **Full** | `(internal)/layout.tsx` + `InternalShell` wrap every authed route; present mode opts out. |
| Investment editing | **Deferred** | `InvestmentPanel` is read-only; editing lands via the service layer later. |
| Dark mode | **Not built** | Light theme only. |

## 6. Accessibility notes (as-built)

The build is consistent about a few a11y basics: nav uses `aria-current`; tables carry
visually-hidden `<caption>`s and `scope`d headers; the compare-table cells have descriptive
`aria-label`s; the formula popover is a real button + `role="tooltip"` + `aria-describedby` and
opens on focus; the guardrail chip pairs icon with text (no color-only state); wide content
(compare table, measurement grid, investment table) scrolls inside `overflow-x:auto` containers
so the page body never scrolls horizontally. Polish beyond these basics (focus-visible styling,
full keyboard traps in modals, motion-reduction) is not comprehensively implemented.
