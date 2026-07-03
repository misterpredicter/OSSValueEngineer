# OpenValue — Testing Plan & As-Built Test Report

**Scope:** the test suite as it exists in the repo, verified against `src/` and `tests/`. This
documents what is actually asserted, not what a spec asked for. Where a behavior is an intentional
MVP stub, it is labeled as such (blueprint §B.10).

**Evidence discipline:** category-derived behavior is tagged `[Observed/Public]` / `[Inferred]`;
OpenValue-original decisions are `[Our design]` / `[Open-source extension]`.

---

## 1. Current test report

```
Test Files 38 passed (38)
 Tests 346 passed (346)
 Duration ~10s (transform ~0.3s, collect ~1s, tests ~4.5s, environment ~0.4s)
```

- **Runner:** Vitest 3.2.6 (`npm test` → `vitest run`). Config in `vitest.config.ts`.
- **Offline, no keys:** every suite runs with `OPENVALUE_AI_PROVIDER=mock`, no `ANTHROPIC_API_KEY`,
 no network. The AI path is the deterministic `MockProvider`; outbound HTTP is only ever reached
 through mocked resolvers in the SSRF suite (no real sockets).
- **Default environment is `node`.** Component/DOM files opt into jsdom with a
 `// @vitest-environment jsdom` docblock. There is no global jsdom.
- **Secrets warning in stderr is expected:** `OPENVALUE_MASTER_KEY is unset … PUBLIC key`. Tests
 intentionally run with the built-in dev key; it is not a failure.

Run it:

```bash
npm install
npm run db:setup # prisma db push to the SQLite dev.db + generate client
npm test # vitest run — all 38 files, ~10s
npm run test:watch # vitest (interactive)
```

### Single-DB serialization (why the suite is not parallel)

`vitest.config.ts` sets `fileParallelism: false`. The integration suites under `tests/**` all share
one physical SQLite `dev.db` and reset it in `beforeEach`/`beforeAll`. Running files in parallel
workers would let one file's reset wipe rows another file is mid-flight on. Serializing test-file
execution removes that cross-file interference; the pure-unit files are cheap enough that the whole
suite still finishes in ~10s. (A per-worker DB was considered and rejected as heavier setup for no
gain at this size.) A few integration suites additionally use their own sandbox DB
(e.g. `tmp-ca10.db` for the CA10 connector/SSRF work) and clean their own tables. `[Our design]`

---

## 2. Test taxonomy

38 files across seven layers. Counts below are the Vitest-reported per-file counts.

### 2.1 Unit — pure functions, no DB, no I/O

| File | Tests | Proves |
|---|---|---|
| `src/lib/money.test.ts` | 6 | Integer minor-unit arithmetic, major↔minor conversion, display rounding at the serializer (resolves spec conflict C1: money is `Int` cents, not `Float`). |
| `src/lib/dates.test.ts` | 5 | Month-key parsing/arithmetic for measurement periods; UTC-stable. |
| `src/lib/ids.test.ts` | 6 | `cuid()`-shaped IDs; the seeded `IdGen` produces fixed IDs (determinism dependency). |
| `src/lib/canonicalize.test.ts` | 6 | Stable JSON canonicalization: key-order invariant for objects, array order significant, `undefined`/function/symbol dropped. This is the hashing substrate for the audit chain and the seed-determinism check. |
| `src/server/formula/parse.test.ts` | 20 | Author-time parser: expression → restricted AST. Runs only at authoring, never at eval (spec conflict C2: AST is the stored + evaluated form). |
| `src/server/formula/validate.test.ts` | 17 | Allowlist enforcement, reference-existence, cycle detection over the linked-input DAG. |
| `src/server/formula/render.test.ts` | 12 | AST → human string for the "formula bar for humans" (derived from AST, never re-parsed). |
| `src/server/formula/evaluate.test.ts` | 14 | Tree-walking evaluator + guards: non-finite rejection, `maxOps` budget bail, lazy `if` branch (unevaluated branch's divide-by-zero must not fire), determinism (same AST+scope → identical result twice), `evaluateCalc` memoized topological order. |
| `src/server/valuation/roi.test.ts` | 13 | ROI math, guardrail multiple (15x), out-of-guardrail flagging. |
| `src/server/valuation/realized.test.ts` | 7 | Realized-value roll-up from monthly measurements in minor units. |
| `src/server/services/astShape.test.ts` | 8 | AST structural invariants the services depend on. |
| `src/components/formula/builderModel.test.ts` | 12 | Formula-builder view model (pure, non-DOM). |

### 2.2 Service + integration — real service layer against SQLite

These drive `src/server/services/*` (the single writer / authorization / audit choke point) exactly
as the REST/MCP/agent adapters do.

| File | Tests | Proves |
|---|---|---|
| `tests/ca3.services.test.ts` | 8 | Snapshot instantiation (deep-copy `UseCaseCard`/`Calculation` with `templateVersionRef`), estimate→actual conversion, carry-forward. Template edits never retro-mutate closed cases (snapshot isolation, R3). |
| `tests/ca6.framework.test.ts` | 7 | Framework authoring: guardrail, shared `GlobalInput` (the only by-reference exception), use-case templates including the linked-input DAG fixture. |
| `tests/ca5.caseView.test.ts` | 6 | Business-case read model: scenarios, cards, live ROI. |
| `tests/ca7.realization.test.ts` | 11 | Close-won → realization scenario, calc conversion, measurement recording, value-summary recompute. Includes the B1/B2/B3 spine regressions (§4). |
| `src/server/events/outbox.test.ts` | 3 | `DomainEvent` transactional outbox emitted in the same tx as the write. |
| `src/server/events/handlers/summary.test.ts` | 6 | Denormalized analytics summary rebuild from domain events. |
| `src/server/jobs/scheduler.test.ts` | 5 | In-process scheduler abstraction (no Redis): enqueue, run, retry. |
| `tests/db-check.test.ts` | 3 | Asserts no SQLite-only features leaked in (Postgres portability guard, R9). |

### 2.3 Security

| File | Tests | Proves |
|---|---|---|
| `tests/ca2.tenancy.test.ts` | 12 | **Cross-tenant probe (T7–T11).** A row created in tenant A is invisible to tenant B — read returns null, update/delete raise `NotFoundError` (404 semantics, **not** 403: no existence oracle). Forged-header workspace overrides rejected. Session revoke stops resolution. `[Our design]` |
| `tests/ca2.identity.test.ts` | 12 | Password login + TOTP MFA gate, session lifecycle. |
| `src/server/auth/authz.test.ts` | 14 | The single `can()` check across the 6 roles (`owner/admin/manager/member/viewer` + `guest`) and object `AclEntry`. |
| `src/server/auth/redact.test.ts` | 6 | Server-side field redaction by role. |
| `src/server/auth/crypto.test.ts` | 9 | `LocalSecretCipher` round-trips per-workspace and rejects a foreign-workspace DEK (secrets stored write-only as ciphertext). |
| `src/server/net/safeFetch.test.ts` | 19 | **SSRF suite (T38–T41).** Scheme allowlist (https-only), DNS-time IP filtering (metadata/loopback/RFC1918/CGNAT/link-local/IPv6 ULA/IPv4-mapped, mixed A-record set, bare private literal), **resolve-then-connect pinning** (no re-resolve between check and connect — DNS-rebind defense), per-hop redirect re-validation + redirect budget, and `validateOutboundUrl` BYOM pre-flight. `[Our design]` |
| `tests/ca11.agent.test.ts` (injection corpus) | in 6 | **Injection corpus (hostile transcript).** A prompt-injection CRM transcript produces only allowlisted staged tools (`input.propose_fill`, `usecase.add`, `hypothesis.draft`); cross-boundary tools (`collaborator.invite`, `export.slides`, `integration.connect`) never reach a staged change; every proposed value is sourced; nothing auto-applies (all `pending`); an over-guardrail fill gets a `⚠` warning; no side effects persist (`MockCrmWriteBack` stays empty). `[Our design]` |
| formula sandbox | across `evaluate`/`validate`/`parse` | **No `eval`/`Function`/`vm` anywhere** (R2). The stored AST is the only evaluated form; guards cap ops/finiteness; the same evaluator path serves projected, realized, and AI-authored formulas. |

### 2.4 API

| File | Tests | Proves |
|---|---|---|
| `tests/ca9.api.test.ts` | 24 | REST cursor pagination (`?cursor=&limit=1..100`, stable `updatedAt desc,id desc`), `Idempotency-Key` on mutations, RFC 9457 problem+json error shapes, **MCP scope gating** (a write tool called with only a read scope is rejected and names the missing scope; tool inventory via `MCP_TOOLS`/`TOOLS_BY_NAME`), cross-workspace 404, **external share redaction** (present DTO leaks no `Minor`/`roi`/`investment`/`guardrailFlag`), the share-verify regression (§4), the A1 webhook-provisioning regression (§4), and export byte-stability. |
| `tests/ca10.integrations.test.ts` | 10 | CRM pull upsert + cursor pagination, HubSpot orphan handling, BYOM admin-gate + SSRF + audit. Connectors are fixture-backed mocks (blueprint §B.10); real adapters are `NotImplemented`. |
| `src/server/integrations/integrations.test.ts` | 8 | Pure connector unit tests: CSV parsing, CRM field mapping, cursor pagination — no DB. |
| `src/server/auth/sso.test.ts` | 6 | OIDC/SAML **stub** validated against fixtures (real IdP is EE — §B.10). |
| `src/server/ai/provider.test.ts` | 6 | Provider abstraction returns `MockProvider` offline; Anthropic seam only when keyed. |
| `src/server/ai/agent-core.test.ts` | 9 | Pure agent-loop logic: intent routing, draft→approval-card shaping, no DB/network. |

### 2.5 Component (React Testing Library, jsdom)

| File | Tests | Proves |
|---|---|---|
| `src/components/case/case.test.tsx` | 9 | Business-case view rendering + interaction. |
| `src/components/analytics/tiles.test.tsx` | 7 | Analytics tiles (with a `__snapshots__/tiles.test.tsx.snap` snapshot). |
| `src/components/formula/FormulaBuilder.test.tsx` | 3 | Formula builder DOM behavior. |
| `src/components/ui/ui.test.tsx` | 6 | In-house UI primitives (no component library). |

### 2.6 End-to-end (service-level golden path)

| File | Tests | Proves |
|---|---|---|
| `tests/golden-path.e2e.test.ts` | 5 | The whole MVP spine **through the service layer** against a fresh SQLite DB, offline, deterministic: framework → create case from a CRM opportunity → mock-AI value hypothesis → create + verify a shared link (assert the external present DTO leaks no internal/guardrail fields) → close-won opens realization → convert a calc → record 6 monthly measurements → assert `realizedToDate == 6300` minor (hand-computed: rates `[9,8,10,11,12,13] × 100`) vs `estimatedToDate == 6000` → assert the analytics summary row rebuilds with the expected columns. Plus the seed-determinism check (§3). |

This is the closest thing to a full user journey. It exercises the same service functions the UI,
REST, MCP, and agent all call, so it is representative of production paths — but it does **not** drive
a rendered browser (see §5).

---

## 3. Determinism strategy

The suite is reproducible by construction, not by luck. `[Our design]`

- **Injected clock and ID generator.** `src/server/services/runtime.ts` bundles a `Runtime`
 (`clock`, `idGen`, `repo`, audit writer). The comment is explicit: *"No domain code reads
 `Date.now()`/`Math.random()`: it reads `rt.clock` / `rt.idGen`."* Tests and the seed install a
 `fixedClock` + `seededIdGen` via `configureSeedRuntime(...)`, so every timestamp and ID is fixed.
- **Canonical hashing.** `src/lib/canonicalize.ts` produces key-order-invariant JSON; it backs both
 the append-only hash-chained `AuditEvent` and the seed-determinism assertion.
- **Seed twice → identical hashes.** `tests/golden-path.e2e.test.ts` ("seed determinism") reseeds
 the Northwind workspace twice from empty and asserts **identical canonical row hashes and stable
 row counts**. Because IDs and timestamps are injected, two independent seed runs are byte-identical.
- **Offline mock AI.** `MockProvider` is deterministic, so AI-authored drafts (hypotheses, input
 fills) are stable across runs with no key and no network.

The audit chain integrity is checked directly: several suites call `verifyChain(repo, workspaceId)`
and assert `{ ok: true }` after mutations (e.g. the A1 webhook regression).

---

## 4. Phase 6 regression tests (6 added)

These pin bugs found and fixed during the Phase 6 code review (see
`docs/code-review-report.md`). Each encodes the pre-fix wrong answer in a comment so a regression is
unambiguous.

**Realization-spine regressions — `tests/ca7.realization.test.ts` (B1/B2/B3):**

- **B1 — spine sums only `shownOnCard` totals.** A calc with a hidden intermediate total (`gross`,
 `shownOnCard:false`) and a shown card total (`net`, `shownOnCard:true`). The roll-up must use the
 shown net (`monthly×6 = 6000` annual → `500/mo`), **not** gross+net. Asserts
 `realizedToDate == 500`, `estimatedToDate == 500`. Pre-fix it summed the hidden total too.
- **B2 — Currency-driver actuals normalized to minor units.** User enters an on-target actual in
 **major** units ($5,000) for a `Currency` driver whose baseline is `500000` minor. The service
 must normalize to minor units so attainment reads **100%**. Asserts `realizedToDate == 500000` and
 `portfolio row attainmentPct == 100`. Pre-fix: `5000` (100× wrong), attainment ~1%.
- **B3 — conversion repoints every subtotal AND total, not just the primary.** The shown `Total`
 reads a converted driver directly while the primary subtotal does not reference it. After recording
 an actual of 20 (baseline 10), the Total must reflect the actual: `realizedToDate == 200`,
 `estimatedToDate == 100`. Pre-fix: `100` — the Total never saw the actual because conversion only
 repointed the primary subtotal.

**API regressions — `tests/ca9.api.test.ts`:**

- **A1 — webhook endpoint provisioning routes through the kernel.** `createWebhookEndpoint` /
 `deleteWebhookEndpoint` must each emit an `AuditEvent` **and** a `DomainEvent` in the same tx, keep
 the hash chain verifying (`verifyChain → {ok:true}`), and never serialize the secret into the event
 payload. Proves provisioning isn't a raw-Prisma bypass of the audit/outbox path (R1).
- **share-verify — `requireEmailVerify` is enforced, not just stored.** Previously the flag was
 set-but-ignored and `/present` served content regardless. Now: before verification `present` is
 **401** (blank/bogus proof also 401); after completing the `/verify` email stub with the minted
 proof it is **200**; a proof minted for a **different** link does not authorize this one; and
 financial fields are absent from the DTO in every case.

(That's five named regressions across four bugs — B1/B2/B3 (realization), A1 (webhook), and
share-verify. The share-verify test also carries the open-link variant as a companion assertion.)

---

## 5. The main testing gap: no headless-browser e2e

**There is no Playwright/Cypress/headless-Chromium test that drives the real rendered app end to
end.** This is the primary gap, stated honestly. What stands in for it:

1. **jsdom component tests** (§2.5) cover React rendering and interaction at the component level, but
 in a simulated DOM, not a real browser — no layout, CSS, real navigation, or network round-trips.
2. **Service-level golden path** (`tests/golden-path.e2e.test.ts`) covers the full business spine
 through the exact service functions the UI calls, but bypasses the HTTP + React shell.
3. **Manual `curl` smoke** against `npm run dev` covers the REST/MCP/share HTTP surface by hand.

The seam between the rendered UI and the REST layer (route handlers wiring, client fetch, browser
navigation, Present mode in an actual browser) is therefore **not** covered by an automated,
full-stack browser test. Closing it means adding a headless-browser suite against a booted
`next dev` — deferred past MVP. Note the PDF export path is explicitly client-print
(`window.print`), so it too is only reachable through a real browser and is currently manual-only.

Other deliberate non-coverage (all intentional MVP stubs per blueprint §B.10, tested at the stub
boundary rather than end-to-end): real OIDC/SAML/SCIM IdPs, real Salesforce/HubSpot/Snowflake/BigQuery
connectors, PPTX/slide export (`{status:"stubbed"}`), embeddings/vector retrieval, live BYOM outbound
calls (registration + SSRF guard tested; external calls disabled by default), and multi-currency FX
conversion (field stored, no conversion).
