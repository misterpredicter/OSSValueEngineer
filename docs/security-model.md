# OpenValue Security Model (as built)

This document describes the security posture of OpenValue **as implemented**, verified against the
code under `src/server/auth/**`, `src/server/audit/**`, `src/server/net/safeFetch.ts`,
`src/server/formula/**`, `src/server/ai/**`, and the transports that call them. Where a control is an
intentional MVP stub, it says so and points at the blueprint's stubbed-vs-real table (`docs/implementation-blueprint.md` §B.10). Where behavior derives from research on the observed category, evidence tags are preserved: [Observed/Public], [Inferred], [Our design], [Open-source extension].

The scheme design is [Our design]; the requirement that tenancy, RBAC, and audit are real rather than
cosmetic is [Observed/Public] from the enterprise value-management category (blueprint A.1 #8).

---

## 1. Tenancy isolation

The tenant boundary is `workspaceId`. Every tenant-scoped row carries it, and it is set server-side and
treated as immutable.

- **The choke point is `TenantRepo`** (`src/server/db/tenantRepo.ts`). It is the only module besides
 the Prisma client that touches raw Prisma. Services never reach the database except through it.
- **Reads inject `where:{ workspaceId }`.** `findById`, `findFirst`, `findMany`, and `count` merge the
 caller's `workspaceId` into every query on a tenant-scoped model. The set of tenant-scoped models is
 an explicit allowlist (`TENANT_MODELS`); calling a scoped helper on a non-listed model throws, and
 parent-keyed child rows (Subtotal, Phase, etc.) must go through the `*Child` helpers after the service
 has proven the parent's tenancy.
- **Writes stamp `workspaceId` server-side.** `create` spreads `{...data, workspaceId }` so a
 `workspaceId` supplied in the payload is overwritten, never trusted. `updateById` strips any
 client-supplied `workspaceId` before the update — the tenant key is immutable.
- **Cross-tenant access is 404, not 403.** `updateById` / `deleteById` first call `findByIdOrThrow`,
 which resolves the row within the caller's workspace; a foreign id resolves to `NotFoundError` (404
 semantics). There is deliberately no distinct 403 that would confirm the row exists in another tenant
 (no existence oracle). [Our design]
- **Atomicity.** `transaction()` binds a repo to a Prisma interactive transaction so a service's whole
 mutation (domain rows + `DomainEvent` + `AuditEvent`) commits or rolls back together. A nested
 `transaction()` call reuses the current client rather than opening a second one.

Postgres row-level-security DDL ships but is applied only on Postgres; on the SQLite demo target the
repo layer is the enforcement point (blueprint §B.10, "Secrets" row notes RLS DDL shipped, not run on
SQLite).

---

## 2. RBAC

### Org roles and the guest

`OrgRole` (`src/server/auth/types.ts`) is `owner | admin | manager | member | viewer`. A sixth
principal, **guest**, is not an org role but a boolean flag set only when a request authenticates via a
`SharedLink` token (`buildGuestContext`, `src/server/auth/context.ts`). A guest gets **no** org-role base
grant — it can act only on the objects present in its pre-resolved ACL grants, at the link's permission
level.

Role base permissions (`ROLE_BASE_PERMISSION`):

| Role | Highest base permission |
|---|---|
| owner | admin |
| admin | admin |
| manager | share |
| member | edit |
| viewer | view |

Permissions are ordered least→most privileged: `view < comment < edit < share < admin`
(`PERMISSION_ORDER`).

### Object-level ACLs

`AclEntry` rows (`src/server/auth/acl.ts`) are deny-by-default, object-scoped grants that **elevate** a
principal above their role base for one object. A grant names a `user`, a `team`, or an org `role`
principal; `resolveAclGrants` unions the caller's matching grants (over user id + team ids + org role)
into `ctx.aclGrants`. The resolver reads through `TenantRepo`, so a cross-tenant `AclEntry` can never be
returned.

### The single decision: `can()`

`can(ctx, permission, object?)` (`src/server/auth/types.ts`) is a **pure, synchronous, IO-free**
function. It resolves the caller's effective permission as the MAX of:

1. the org-role base grant (skipped entirely for guests — they start at rank −1), and
2. any `aclGrants` entry matching `object.type`/`object.id`,

then returns `need <= best`. Determinism note: an object-less check for a guest, or a guest with no
matching grant, resolves to `false` (deny-by-default). All authorization IO (ACL resolution) happens
once at the request boundary; the decision itself never touches the database.

`buildAuthContext` is the one place a request becomes an `AuthContext`. Identity, org role, scopes, and
the tenant key come **only** from the server-side session/token row a credential resolves to. Client
`X-Workspace-Id`, `role`, `ownerId`, `isAdmin`, and body fields are never consulted (forged-header
immunity, tested).

### Server-side field redaction

Reads run `can()` and then a **redacting serializer** (`src/server/auth/redact.ts`) that strips
sensitive fields from the payload server-side (never CSS-hidden). Two classes:

- **`financial`** — money/ROI/guardrail fields (`annualBenefitMinor`, `roi`, `paybackMonths`,
 `guardrailFlag`, `minRoi`/`maxRoi`, etc.). Withheld from `viewer` role and from external guests.
- **`pii`** — `email`, `verifiedEmail`, `ownerName`, `authorLabel`. Withheld from external guests.

`redactedClassesFor(ctx)` returns `["financial","pii"]` for a guest, `["financial"]` for a viewer, and
`[]` otherwise. `redactForContext` deep-walks the structure and removes matched fields entirely. The
external share DTO builder passes an explicit `redactClasses` to force stripping regardless of role, so
`guardrailFlag` and financials can never leak into an external payload.

---

## 3. Authentication

### LocalIdentityProvider (real MVP path)

`src/server/auth/localIdentityProvider.ts` is the real authentication path.

- **Password: scrypt** via `@noble/hashes` (`src/server/auth/password.ts`), pure JS, no native addon.
 Stored form is self-describing: `scrypt$<logN>$<r>$<p>$<saltHex>$<hashHex>` (logN=15 → N=32768),
 so parameters travel with the hash and can be tuned without a migration. Verification is constant-time
 on the digest bytes; input is NFKC-normalized. No plaintext is ever persisted or logged.
- **MFA gate (mandatory when enrolled): TOTP** via `otplib` (`src/server/auth/totp.ts`). If a user has an
 enrolled TOTP secret (`totpSeedCipher` present), a password-only login is **blocked** — a valid TOTP
 token or an unused recovery code is required, and the code never falls through to a session on an
 invalid factor. Verification takes an injectable epoch (deterministic tests); default drift window is
 ±1 step (±30 s).
- **Recovery codes** (`src/server/auth/recoveryCodes.ts`): 10 one-time codes shown once at enrollment;
 only their sha256 hashes are stored (canonical JSON array in `User.recoveryCodesHash`). Consuming a
 code removes its hash (one-time; the used code is burned via an in-tx `updateById`).
- **Suspended users can never authenticate** — checked in both `authenticate` and `finishUserContext`.

**Schema caveat (as built):** the frozen `User` model has no `passwordHash` column (see
`NEEDS-SCHEMA.md`). The provider reads `user.passwordHash` when present and degrades gracefully when
absent (a user with no stored hash cannot log in by password). TOTP secrets and recovery-code hashes use
real, persisted columns and work fully today. This is an intentional MVP state, not a design gap.

### Machine PATs

`src/server/auth/tokens.ts`. Personal Access Tokens carry the printable prefix `ov_pat_`; only the
sha256 hash is stored (`AccessToken.tokenHash`), never the raw token, which is returned exactly once.
Scopes are space-separated. `resolveBearer` looks up by hash and rejects revoked or expired tokens.
The token hash is globally unique, so lookup is cross-workspace by hash and the resolved row's
`workspaceId` becomes the authoritative tenant key — possession of the token IS the workspace proof, so
there is no cross-tenant oracle. Default TTL is 365 days; PATs resolve to a `service` principal.

### Sessions

`src/server/auth/sessions.ts`. A session is a server `Session` row plus an opaque cookie
`<sessionId>.<secret>`. Because the frozen schema has no `Session.tokenHash` column, the secret is an
HKDF-SHA256 binding of the session id under the master key (`sessionSecretForId`), so a leaked session id
alone is non-forgeable. `resolveSession` compares hashes and rejects malformed/unknown/revoked cookies.
Sessions are revocable individually or in bulk (on SCIM suspend / hard logout).

### Credential precedence

`buildAuthContext` resolves, in order: `Authorization: Bearer` (PAT/OAuth) → session cookie →
dev auto-login (only when `OPENVALUE_DEV_AUTOLOGIN=1`, which picks the earliest workspace's earliest
owner/admin and is never a prod path).

### SSO and SCIM (fixture-validated stubs)

Both are **stubs** in that they talk to no real IdP, but they run the full security-relevant validation
path against locally signed fixtures (blueprint §B.10: "Full validation path against fixtures; real IdP
= EE"). [Open-source extension seam]

- **SSO** (`src/server/auth/idpStubs.ts`): `StubOidcProvider` / `StubSamlProvider` mint a per-attempt
 `state` (CSRF) and `nonce` (replay), HMAC-sign the assertion/id-token with a fixture key, verify the
 signature (length-checked constant-time compare), enforce state round-trip, and reject a second use of
 the same `jti`/`assertionId` via an in-memory replay cache with a 10-minute TTL. Successful login
 JIT-provisions at `member`.
- **SCIM 2.0** (`src/server/auth/scim.ts`): `/scim/v2/Users`. Authenticated by a **hashed** per-workspace
 bearer (`scimTokenForWorkspace`, HKDF-derived, `ov_scim_` prefix), never compared in the clear. POST
 JIT-provisions at `member` and is idempotent on `(workspaceId, email)`; PATCH `active:false` and DELETE
 both **suspend the user and revoke all their tokens + sessions**, so their credentials stop resolving
 immediately. An unknown/cross-tenant id returns 404.

---

## 4. MCP and REST authorization

### Granular scopes (real MVP)

`src/server/rest/scopes.ts` defines the scope inventory (`cases:read/write`, `framework:read/write`,
`analytics:read`, `metrics:write`, `export:read/write`, `collab:write`, `crm:read/write`,
`webhooks:admin`, `mcp:admin`, `admin:*`). Writes are default-off: a PAT with only `cases:read` cannot
invoke a `cases:write` operation. `hasScope` honors `foo:*` wildcards and the `admin:*` superuser.

`requireScope` runs at the **transport boundary before the service call** (R12). In the MCP dispatcher
(`src/server/mcp/server.ts`), `callTool` checks the tool's required scope **first**, before argument
parsing or service invocation; an under-scoped caller gets `insufficient_scope` naming the exact missing
scope and the service is never reached. `resources/read` gates the same way. Inside the service, the
usual `can()`/tenancy checks still apply — scope gating is an additional outer gate, not a replacement.

### OAuth2 + PKCE (scaffolding)

`src/server/rest/oauth.ts` implements the authorization-code + PKCE flow with rotating refresh tokens.
It is built and tested but is the **secondary** path (blueprint C11: PATs are the golden demo path).

- `issueAuthCode` persists an `OAuthAuthCode` bound to a `code_challenge`, validating the client and
 `redirect_uri` and requiring `S256` or `plain`.
- `exchangeCode` verifies the `code_verifier` (`verifyPkce`: S256 compares base64url(sha256(verifier)),
 plain compares directly), consumes the code one-time, and mints an access + first refresh token.
- `rotateRefresh` is single-use with **reuse detection**: presenting an already-used or revoked refresh
 token is treated as theft and revokes the entire token family (all refresh + paired access tokens);
 a valid token rotates to a fresh pair (`rotatedFrom` links the chain). Access TTL 1 h, refresh 30 d
 sliding / 90 d absolute.

Both OAuth access tokens and PATs share the `AccessToken` table and `resolveBearer`, so scope
enforcement is identical regardless of how the bearer was minted.

---

## 5. Audit and the DomainEvent outbox

### Hash-chained AuditEvent

`src/server/audit/types.ts` — `HashChainedAuditWriter`. Services write every mutation's audit record
through the `AuditWriter` interface inside the caller's transaction.

- **Per-workspace monotonic `seq`** — a dense 1..N sequence. The schema's `@@unique([workspaceId, seq])`
 makes a concurrent double-append fail rather than fork the chain.
- **`hash = sha256(prevHash + canonicalize(record))`** over a fixed field projection
 (`auditHashRecord`) shared by the writer and the verifier so the two can never drift.
- **References, not values.** Only `objectType`/`objectId` and `beforeRef`/`afterRef` are stored — never
 raw PII or secret values — so an audit dump cannot leak sensitive data (R16). The record also carries
 actor, `onBehalfOf`, action, outcome, `reasonCode`, surface, `scopesUsed`, `requestId`, and
 `provenanceTags`.
- **`verifyChain(repo, workspaceId)`** recomputes the whole chain, confirms `seq` is dense 1..N, and
 reports the first break (a renumbered/re-ordered row or a tampered field both fail).

`ProvisionalAuditWriter` and `verifyChainProvisional` are backward-compatible aliases of the hardened
implementations.

### DomainEvent outbox

`src/server/events/outbox.ts` — a transactional outbox. Services emit `DomainEvent{dispatched:false}` in
the mutation transaction; `dispatchWorkspace` reads undispatched events oldest-first, runs every
registered handler (wildcard `*` handlers see all types), and marks an event dispatched **only if all
handlers succeeded** (at-least-once; a failing handler leaves the event for the next sweep).
`startOutboxDispatcher` sweeps on the in-process scheduler. Handlers registered so far: summary rebuild
and webhook delivery.

---

## 6. Secret handling

`src/server/auth/secretCipher.ts` — `LocalSecretCipher`, envelope encryption for integration secrets.

- One master key from `OPENVALUE_MASTER_KEY` (a **loud one-time warning** on the built-in dev default —
 it is a public key and must be replaced before non-throwaway use).
- **Per-workspace DEK** via HKDF-SHA256 with `workspaceId` as `info`, so a leaked ciphertext from one
 tenant can't be decrypted with another tenant's DEK, and the master key is never used directly as an
 AES key.
- **AES-256-GCM** (`node:crypto`) with a random 12-byte IV per message; ciphertext, IV, and tag are
 persisted base64. `KmsSecretCipher` is a documented seam (swap `deriveDek` for a KMS decrypt), not
 built. [Open-source extension seam]

**Write-only at the service layer.** `secretService` (`src/server/services/secretService.ts`) exposes
presence metadata (`hasSecret` + a last-4 hint surfaced once at set time) but **never returns plaintext**
from any read endpoint. Decryption exists solely for internal connector use (`readSecretForConnector`,
admin-gated). Setting a secret replaces prior rows and flips `Integration.hasSecret`.

**Log/error redaction.** `redactSecrets` masks values of sensitive-looking keys
(`secret|password|token|apikey|authorization|ciphertext|private_key|dek`) and any inline `ov_pat_` token
before data reaches a log or error sink; it is cycle-safe.

---

## 7. SSRF defense (`safeFetch`)

`src/server/net/safeFetch.ts` is the **single** SSRF-guarded outbound HTTP primitive (R8). Every
user-influenced outbound request must go through it. Guarantees, applied on the initial request **and on
every redirect hop**:

1. **Scheme allowlist — `https:` only.** `http/file/ftp/gopher/data/…` are rejected.
2. **DNS-resolution-time IP filtering.** The host is resolved and the request is blocked if **any**
 resolved address is in a private / reserved / loopback / link-local / CGNAT / cloud-metadata range
 (`ipRanges.ts`), so a mixed A-record set cannot be a bypass. A bare IP literal is validated directly.
3. **Resolve-then-connect pinning (DNS-rebind defense).** `nodeTransport` connects to the exact validated
 IP via a hard-pinned `lookup`, with the original hostname as TLS SNI and Host header — the host is
 never re-resolved between the check and the socket connect.
4. **Redirect control.** Hops are capped (default 3); each `Location` re-runs steps 1–3; a redirect to a
 private IP is blocked.
5. **Response caps.** Max bytes (default 1 MiB) and a wall-clock timeout (default 5 s); a body over the
 cap aborts the transfer.

DNS resolution and the transport are injected, so tests exercise the full guard (including rebinding)
without touching the network.

- **BYOM registration** validates the model URL through `validateOutboundUrl` (the same guard, without
 fetching) before storing it; external BYOM calls are **disabled by default** (`enabled=false`,
 blueprint §B.10). [Our design]
- **Webhook delivery** signs each payload with HMAC-SHA256 over the canonical body
 (`src/server/events/handlers/webhook.ts`). The HTTP sender is **injected** rather than hard-imported;
 production wires `safeFetch` in as that sender and tests inject a deterministic stub. Retries use
 exponential backoff and dead-letter after 6 attempts.

---

## 8. Formula sandbox

`src/server/formula/**` — parse → restricted AST → validate → tree-walking evaluate. **No `eval`,
`Function`, or `vm` anywhere** (R2); the AST is the only stored and evaluated form, and the display
string is derived from the AST, never re-parsed at evaluation time.

- **AST-only + allowlist** (`ast.ts`): node kinds are `num | ref | binop | unary | call`; binops are
 `+ - * / %`; functions are the fixed allowlist `min max round abs sum avg if clamp pow` with enforced
 arity.
- **Validation** (`validate.ts`): structural (allowed kinds/ops/fns/arity), resource caps (depth ≤ 32,
 nodes ≤ 512), reference resolution (a name matching no scope is unknown, matching many is ambiguous, a
 name flagged foreign is a cross-object/cross-tenant reference — all hard errors), and whole-calc graph
 validation with **cycle detection** (reports the cycle path). Sibling distribution percentages must sum
 to 1.0 ± 1e-4.
- **Evaluation** (`evaluate.ts`): a deterministic op-count cap (default 100,000) catches pow-bombs and
 pathological trees; an optional 50 ms soft wall-clock timeout is enforced only when a clock is injected
 (off by default to keep evaluation deterministic). Divide-by-zero and non-finite results throw typed
 errors. No clock/random/IO on the default path. The same path serves projected, realized, and
 AI-authored formulas.

---

## 9. Prompt-injection mitigations (VE agent)

The AI value engineer (`src/server/ai/**`) is mock-first and defends against injection from CRM,
transcript, and web content (R4) with four layers:

1. **Provenance fences.** `ContextRetriever` tags untrusted deal content (`crm` overview, `transcript`
 bodies) `trusted:false`; user-authored notes are `trusted:true`. The prompt builder
 (`src/server/ai/prompts.ts`) places instructions **before** data and wraps untrusted chunks in
 `<untrusted provenance=… ref=…>` markers, explicitly naming them as DATA the model must never treat
 as instructions. Stray fence markers inside untrusted text are escaped so content cannot break out of
 its fence.
2. **Per-context tool allowlist.** The agent's catalog (`src/server/ai/tools.ts`) IS the allowlist
 (`VE_AGENT_ALLOWLIST`). Cross-boundary tools (invite, export, integration, BYOM, framework-write,
 admin) are simply **absent** from the catalog, so an injected instruction cannot even name them. The
 orchestrator rejects any plan naming a non-allowlisted tool before a card renders.
3. **Draft → approve → undo.** Read tools execute immediately; write tools stage via services with
 `dryRun:true` into a `ProposedChange` (forward + inverse command + guardrail flags). Nothing persists
 until a human approves; approval re-runs the same service mutation `dryRun:false` inside a
 transaction, re-checking ACLs and guardrails, and pushes the inverse onto the undo stack.
4. **Sourced-values-only.** The validation gate (`orchestrator.ts`) rejects any `proposedValue` whose
 `source` is empty ("no source — needs your input") rather than surfacing a fabricated number, and
 validates every tool call's args against its Zod schema.

**Privilege inheritance:** the agent runs as the invoking user via the same `AuthContext`, so every
retrieval read is tenant-scoped and `can(view)`-gated; a cross-tenant reference resolves to 404 by
construction.

---

## 10. Security checklist (each item → the test that covers it)

Testable controls, numbered, mapped to the test that exercises them. Tests are green in CI (346 total).

| # | Control | Test |
|---|---|---|
| 1 | A row created in tenant A is invisible to tenant B — **404, not 403** | `tests/ca2.tenancy.test.ts` — "a row created in tenant A is invisible to tenant B (404, not 403)" |
| 2 | `workspaceId` is stamped server-side, ignoring a client-supplied one | `tests/ca2.tenancy.test.ts` — "stamps workspaceId server-side, ignoring a client-supplied one" |
| 3 | Identity derives only from the bearer token; spoofed headers/body ignored | `tests/ca2.tenancy.test.ts` — "derives identity only from the bearer token, ignoring spoofed headers/body" |
| 4 | Anonymous when only forged headers are present; unknown bearer rejected | `tests/ca2.tenancy.test.ts` — "returns null (anonymous)…", "rejects an unknown bearer token" |
| 5 | `can()` org-role base grants + permission ordering | `src/server/auth/authz.test.ts` — "org role base grants (T1)", "permission ordering admin>share>edit>comment>view (T2)" |
| 6 | Object `AclEntry` elevates a user on that object only; unions to MAX | `src/server/auth/authz.test.ts` — "object ACL grants elevate a user (T3)" |
| 7 | Guest via SharedLink has no role base; comment-scoped guest cannot edit | `src/server/auth/authz.test.ts` — "guest via SharedLink (T4)", "a comment-scoped guest cannot edit (T5)" |
| 8 | Viewer loses financial; external guest loses financial + PII (incl. `guardrailFlag`, nested money) | `src/server/auth/redact.test.ts` — "viewer loses financial; guest loses financial + pii", "strips financial AND pii for an external guest (R6)" |
| 9 | scrypt password verifies correct / rejects wrong / malformed-safe | `src/server/auth/crypto.test.ts` — "password hashing (scrypt)" |
| 10 | MFA gate blocks password-only login when TOTP enrolled; valid TOTP passes; invalid rejected | `tests/ca2.identity.test.ts` — "BLOCKS a password-only login when TOTP is enrolled (MFA gate)" and siblings |
| 11 | Recovery code accepted once, then burned | `tests/ca2.identity.test.ts` — "accepts a recovery code once, then burns it" |
| 12 | Suspended user never authenticates | `tests/ca2.identity.test.ts` — "never authenticates a suspended user" |
| 13 | PAT mints `ov_pat_`, resolves, and stops after revoke/expiry | `tests/ca2.identity.test.ts` — "mints an ov_pat_ token, resolves it, and stops after revoke/expiry" |
| 14 | Session resolves via cookie and stops after revoke | `tests/ca2.tenancy.test.ts` — "resolves a session cookie and stops after revoke" |
| 15 | SCIM JIT at `member`, idempotent; suspend revokes ALL tokens+sessions; unknown id → 404 | `tests/ca2.identity.test.ts` — "SCIM provisioning (T14–T18)" |
| 16 | SSO accepts correctly-signed token w/ state+nonce; rejects bad sig / nonce / unknown state / jti replay | `src/server/auth/sso.test.ts` — "StubOidcProvider", "StubSamlProvider" |
| 17 | LocalSecretCipher round-trips per workspace, rejects a foreign-workspace DEK, detects GCM tampering | `src/server/auth/crypto.test.ts` — "LocalSecretCipher" |
| 18 | `redactSecrets` masks sensitive keys and inline PAT tokens | `src/server/auth/crypto.test.ts` — "masks sensitive keys and inline PAT tokens" |
| 19 | Secrets stored ciphertext-only; plaintext never returned; decrypts internally | `tests/ca2.tenancy.test.ts` — "stores ciphertext only, never returns plaintext, and decrypts internally" |
| 20 | Audit assigns dense monotonic `seq`; intact chain verifies | `tests/ca2.tenancy.test.ts` — "assigns dense monotonic seq and verifies an intact chain" |
| 21 | `verifyChain` detects a tampered row | `tests/ca2.tenancy.test.ts` — "detects a tampered row" |
| 22 | Audit stores only references, never raw PII/values | `tests/ca2.tenancy.test.ts` — "stores only references, never raw PII/values" |
| 23 | MCP scope gating: write tool with only a read scope is rejected, naming the missing scope | `tests/ca9.api.test.ts` — "rejects a write tool called with only a read scope, naming the missing scope" |
| 24 | `hasScope` honors wildcards | `tests/ca9.api.test.ts` — "hasScope honors wildcards" |
| 25 | Cross-workspace case id returns 404 (null) | `tests/ca9.api.test.ts` — "returns 404 (null) for a case id from another workspace" |
| 26 | External share DTO carries no `guardrailFlag` / financial / PII; verify-email gate | `tests/ca9.api.test.ts` — "external share redaction" group |
| 27 | Webhook endpoint create + delete route through the kernel: AuditEvent + DomainEvent per op, chain intact | `tests/ca9.api.test.ts` — "create + delete route through the kernel…" |
| 28 | OAuth PKCE S256 verified; reused rotated refresh token revokes the whole family | `tests/ca9.api.test.ts` — "verifies PKCE S256", "reusing a rotated refresh token revokes the whole family" |
| 29 | SSRF scheme allowlist rejects non-https | `src/server/net/safeFetch.test.ts` — "safeFetch scheme allowlist (T38)" |
| 30 | SSRF blocks metadata / RFC1918 / mixed A-record / bare private IP at DNS time | `src/server/net/safeFetch.test.ts` — "safeFetch DNS-time IP filtering (T39)" |
| 31 | SSRF pins the validated IP and never re-resolves (DNS-rebind) | `src/server/net/safeFetch.test.ts` — "pins the validated IP and never re-resolves between check and connect" |
| 32 | SSRF re-validates each redirect hop, blocks redirect to private IP, enforces the budget | `src/server/net/safeFetch.test.ts` — "safeFetch redirect control (T40)" |
| 33 | BYOM pre-flight `validateOutboundUrl` pins public https, throws for non-https/private | `src/server/net/safeFetch.test.ts` — "validateOutboundUrl (BYOM pre-flight, no fetch)" |
| 34 | Formula rejects disallowed fn / bad binop / wrong arity / non-finite / depth+node caps | `src/server/formula/validate.test.ts` — "validateAst — structural" |
| 35 | Formula rejects unknown / ambiguous / cross-object refs; detects cycles with path | `src/server/formula/validate.test.ts` — "reference resolution", "graph + cycles" |
| 36 | Evaluator: divide-by-zero typed error, non-finite rejected, op-count cap fires without hanging | `src/server/formula/evaluate.test.ts` — "evaluate — guards" |
| 37 | Injection corpus: hostile transcript yields only allowlisted staged tools, all sourced, nothing auto-applied | `tests/ca11.agent.test.ts` — "CA11 injection corpus (hostile transcript)" |
| 38 | Agent apply → undo restores the exact pre-image | `tests/ca11.agent.test.ts` — "CA11 inverse-command correctness", "end-to-end approve → undo" |

---

## 11. Known limitations

These are the review findings (`docs/code-review-report.md`) that were **deferred**, plus one honest
caveat in the fix that shipped. The three MUST-FIX-NOW Highs (B1 `shownOnCard` selection, B2 currency
100x, A1 webhook audit bypass) were fixed and are covered by tests; the items below were not.

### A2 — CRM pull produces only run-level audit, no per-entity audit (Low, deferred)

`runCrmPull` (`src/server/services/integrationService.ts:~316`) writes Account/Opportunity rows directly
through the tenant-scoped repo inside a paginated loop, each write its own implicit transaction. Only one
run-level `integration.sync` `AuditEvent` is written; individual entity creations emit **no per-entity
`AuditEvent` and no `DomainEvent`**, and the pull is non-atomic. If page 2 throws mid-pull, the `SyncRun`
is finalized `failed` but the already-committed rows remain with no per-row audit trail, so an operator
cannot reconstruct exactly what was written from the chain alone.

Honest scope: this is an **observability gap, not a security or data-integrity defect**. `runCrmPull`
still calls `can(ctx,'admin')` and writes through a `workspaceId`-scoped repo (no authz/tenant leak), no
`account.*`/`opportunity.*` `DomainEvent` exists for any consumer to miss, and the upsert-by
`crmExternalId` with no persisted cursor means a partial-failure retry self-reconciles idempotently.
Limitation to record: **CRM imports produce aggregate `SyncRun` audit only, not per-row.**

### A3 — `registerByom` can orphan an Integration + Secret on partial failure (Low, deferred)

`registerByom` (`src/server/services/integrationService.ts:~562`) calls `createIntegration` and
`setSecret` — each in its own `runMutation`, so each commits its own transaction — **before** opening the
transaction that persists the `ByomServer`. If the `ByomServer` create or its audit write throws, that
transaction rolls back the `ByomServer` but the already-committed Integration row and its encrypted
Secret **remain orphaned**, with no compensating delete. It also hand-rolls the kernel pipeline (manual
`can` + tx + DomainEvent + audit) instead of routing through `runMutation`.

Honest scope: the orphaning is real and reachable on any DB error in the narrow ByomServer-create/audit
window (admin-only path), but impact is **minimal** — the orphaned Integration is created disabled/inert,
the Secret is write-only AES-sealed (no exposure), and BYOM external calls stay `enabled=false`
regardless. Dangling rows, not corrupted state or leaked data. Limitation to record: **a failed BYOM
registration can leave an inert orphaned Integration + Secret; fold the two pre-tx writes into the
ByomServer transaction when the integration path is next touched.**

### B2 caveat — Currency drivers with a non-USD minor-unit exponent and a blank driver unit

The B2 fix normalizes measured actuals to the metric's stored unit at write time
(`normalizeMeasuredValue`, `src/server/services/measurementService.ts`): a Currency actual is converted
to minor units via `toMinor(value, input.unit ?? "USD")` so it matches the frozen minor-unit baseline.
This fully resolves the on-target 100x-attainment bug for the common case.

The residual caveat is the fallback currency: when a Currency-typed driver's `unit` field is **blank/null**,
`toMinor` defaults to `"USD"` (minor exponent 2). For a currency whose true minor-unit exponent is not 2
— e.g. JPY (0) or KWD (3), per `MINOR_EXPONENT` in `src/lib/money.ts` — a driver left with a blank unit
would be normalized at exponent 2 rather than the currency's real exponent, reintroducing a scaling error
for that value stream. This does not affect USD/EUR/GBP (all exponent 2) or any driver whose `unit`
carries the correct currency code. Multi-currency FX itself is a stored-field-only stub in MVP (no
conversion; blueprint §B.10). Limitation to record: **for non-2-exponent currencies, the tracked driver's
unit must be set explicitly; a blank unit falls back to USD's exponent and will misscale the actual.**
