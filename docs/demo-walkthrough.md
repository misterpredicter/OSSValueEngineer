# OpenValue demo walkthrough

A step-by-step click-through of the golden path against the seeded **Northwind Analytics**
workspace. Every screen below is populated by `npm run seed` — no manual data entry needed.

## Setup

```bash
npm install && npm run db:setup && npm run seed
OPENVALUE_DEV_AUTOLOGIN=1 npm run dev
```

Open <http://localhost:3000>. Dev auto-login lands you in **Northwind Analytics** as
`admin@northwind.example` (the seed writes this workspace first, so it is the auto-login target).

The golden path is **framework → case → hypothesis → share → realization → analytics**. It matches
the automated end-to-end test in `tests/golden-path.e2e.test.ts`, so what you click is what CI
asserts.

---

## 1. Framework — `/framework`

The value framework is the reusable library every business case is built from.

- **ROI guardrail** (`/framework/guardrail`): min **3x**, max **15x**. A case whose ROI falls
 outside this band is flagged **internally** (never externally — see step 4).
- **Global inputs** (`/framework/global-inputs`): "Fully-loaded hourly cost" at **$75.00/hr**,
 shared by reference. This is the one exception to snapshot isolation: edit it and the impact
 preview shows every use case that re-resolves. Editing it changes live cases; editing any other
 template field does not (snapshots are frozen at instantiation).
- **Use cases** (`/framework/use-cases/[id]`): cost / revenue / risk use cases, each with a typed
 inputs → subtotal → total calculation authored in the formula builder. One use case ("Support
 quality index") is deliberately non-monetary and uses a linked input derived from a subtotal,
 exercising the dependency graph and cycle detection.

## 2. Business case — `/` then open *Contoso Platform Expansion*

The home page lists the three seeded cases. Open the pre-sale one.

- Use-case cards are **snapshots** of the framework templates (edit the framework afterward and this
 case does not change).
- Override an input and watch **annual benefit, ROI, and payback recompute live**. All money is in
 integer minor units under the hood; only the display rounds.
- Hover a total to see the plain-language formula trail (rendered from the stored AST, never
 re-parsed).

## 3. Value hypothesis (on the case)

The AI value engineer drafts a qualitative **priorities / challenges / future state** narrative
*before* any ROI math. Offline (no key), this is the deterministic MockProvider, so it is identical
every run. Every AI write is staged as an approval card first; nothing is applied without a click,
and any unsourced number is refused rather than fabricated.

## 4. Share — `/share/{token}` (external, redacted)

The pre-sale case has a shared link with the email-verify stub. Open the external present view (or
`POST /api/share/{token}/verify` then `GET /api/share/{token}/present`).

This is the **redaction boundary**. The external payload is a curated, server-built projection: it
carries the case name, scenarios, and use-case cards, and **nothing else**. The internal guardrail
flag, ROI, investment figures, notes, and any PII are stripped server-side — even when the case is
out of its ROI guardrail. The internal fields are not hidden with CSS; they never leave the server.

## 5. Realization — open *Adventure Works Renewal* → Realization

Close-won opens exactly one **realization scenario** (the bridge — no re-keying). A card's projected
calculation is **converted** one-way to tracking: the projected value is frozen as an immutable
baseline, and an improvement-metric time series is created for actuals.

The mature case has **6 monthly measurements** (`2026-01` … `2026-06`) with one dip then recovery.
Carry-forward fills any gap month. The **value summary** shows realized-to-date against the frozen
estimate:

- realized-to-date = **6,300** minor units ($63.00 in the demo's small units),
- estimated-to-date = **6,000** minor units,

so this case is **at/above** estimate. Milestones (a completed go-live and an open adoption ramp)
appear grouped global-then-use-case. The Fabrikam case is the same mechanic but **below** estimate.

## 6. Analytics — `/analytics`

The default view ("Portfolio Overview") renders from the `BusinessCaseSummary` read model, which is
rebuilt by a DomainEvent handler and never hand-set. You get portfolio benefit by account, pipeline
value by stage, win-rate by use case, realized-vs-promised, and a sortable portfolio table — all
non-empty from the seed, offline.

---

## Same path, via the agent surface

Every step above is also reachable through the MCP server at `/api/mcp` and the REST API at
`/api/v1`, scope-gated, returning the same results as the UI. For example: `value_framework_get`,
`create_smart_business_case`, `generate_value_hypothesis`, `convert_calculation`,
`measurement_record`, `value_summary_get`. Write tools require default-off scopes; a write tool
called with only a read scope returns `insufficient_scope`.
