# OpenValue Roadmap — MVP / v1 / v2

Grounded in the as-built system (`docs/architecture.md`), the review findings
(`docs/code-review-report.md`), and the honest gap list (`docs/known-unknowns.md`). Items are
labeled by where they sit relative to what exists today. "[Our design]" and "[Open-source
extension]" mark decisions that go beyond publicly observed category behavior.

## Where the MVP stands (shipped, this program)

A single Next.js app, offline one-command demo, 346 tests. Working end to end: value framework
authoring (use cases, typed inputs, AST formulas with cycle detection, global inputs, ROI
guardrails); business cases instantiated as template snapshots; scenarios, investment, live
ROI/payback; AI-assisted value hypothesis (mock-first, draft→approve→undo); external share with
enforced email-verify and financial redaction; close-won → value realization with one-way
estimate→actual conversion, monthly measurements, carry-forward, realized-vs-estimated summary and
milestones; analytics views/tiles over an event-rebuilt read model; REST `/api/v1` + a 22-tool MCP
server with granular default-off write scopes; mock CRM + warehouse connectors with an SSRF guard;
tenancy, 5-role RBAC + object ACLs, hash-chained audit, local identity with TOTP.

Deliberately stubbed in the MVP (see `docs/known-unknowns.md`): real SSO/SCIM (fixture-validated
stubs), real Salesforce/HubSpot/Snowflake/BigQuery adapters (mock only), slide/PPTX export
(returns `stubbed`), NL analytics agent, embeddings/vector retrieval, KMS-backed secrets, Postgres
RLS enforcement, multi-instance job scheduling.

## v1 — make it dependable and self-hostable for real teams

Goal: a team can self-host OpenValue against Postgres and run real pre-sale + post-sale value work
without the mock scaffolding.

1. **Postgres as a first-class target.** Flip the provider, apply `prisma/rls.sql`, and run the
 full suite against Postgres in CI (the schema is already portable). Promote `String` enums to
 native enums and money `Int` to `Decimal` where useful. Swap the in-process scheduler for a
 durable queue (Redis/pg-boss) so background sync/webhooks survive multi-instance.
2. **Currency correctness (closes the residual B2 caveat).** Replace the 5-currency exponent table
 in `src/lib/money.ts` with a complete ISO-4217 exponent map, and carry the business-case
 currency onto improvement inputs so zero/three-decimal currencies (JPY, KRW, BHD, KWD) can never
 silently mis-scale. Add a property test across all exponents.
3. **Close the two deferred review findings.** Route CRM-pull Account/Opportunity writes through a
 kernel-audited service (A2) so imports are per-entity audited; fold `registerByom`'s
 pre-transaction Integration+Secret writes into the ByomServer transaction (A3) so a partial
 failure cannot orphan rows.
4. **One real CRM + one real warehouse connector.** Salesforce (OAuth, Opportunity read +
 business-case write-back) and Snowflake (key-pair, the `(account, metric, period)` view
 contract). The connector interfaces and mock adapters already define the shape.
5. **Real SSO/SCIM.** Turn the fixture-validated OIDC/SAML/SCIM stubs into real IdP integrations
 (the validation paths — nonce/state/replay, suspend-revokes-tokens — already exist).
6. **A headless-browser e2e** (Playwright) driving the golden path in a real browser, closing the
 main testing gap (today it is a service-level test + jsdom components + curl smoke).
7. **Slide export.** Replace the stub with a real deck (server-rendered PPTX or a print-optimized
 present view export).

## v2 — the compounding data layer and agent-native depth

Goal: the differentiators that need scale and data, not just features.

1. **Continuous verified value from product/warehouse data** [Observed/Public category behavior;
 OpenValue self-hosted framing is Our design]. Scheduled warehouse ingestion feeding realization
 measurements automatically, so realized value updates without manual entry — the self-hosted
 loop is the wedge no proprietary competitor offers.
2. **Reusable evidence, proof points, and benchmarks** [Observed category concept]. A workspace
 library of citations/benchmarks attached to global inputs and use cases, reused across cases —
 the "compounding data layer." Keep benchmarks user-supplied; do not fabricate.
3. **Value-story performance analytics** [Inferred]. Which use cases / value drivers correlate with
 won and with realized value — an attribution model over the analytics read model.
4. **Embeddings + retrieval for the agent** [Our design]. Replace the MVP's structured/keyword
 retrieval with a tenant-partitioned vector store for similar-case and evidence retrieval; keep
 the ACL-through-the-service-layer guarantee.
5. **Deeper agent intents + evals** [Our design]. Beyond draft/suggest/fill/hypothesis: full
 business-case drafting from a transcript, QBR narrative generation, renewal/expansion framing,
 each with a golden-transcript eval suite. Preserve the draft→approve→undo and sourced-values-only
 guarantees.
6. **Plugin/extension surface** [Open-source extension]. A stable connector SDK (CRM, warehouse,
 content) and MCP-tool plugin points so the community adds integrations without forking core.
7. **Community vs enterprise boundary.** Keep open: the domain model, formula engine, MCP server,
 REST API, core UI. Candidate commercial: managed hosting, SSO/SCIM at scale, advanced analytics,
 KMS-backed secret management, cross-workspace org administration.

## Explicitly not planned

Fabricated benchmarks or auto-published AI changes (both violate the safety model); scraping or
reproducing any competitor's proprietary content (clean-room stance); a closed core.
