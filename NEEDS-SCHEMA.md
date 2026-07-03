# NEEDS-SCHEMA — requested additive schema changes

The schema (`prisma/schema.prisma`) is FROZEN and owned by CA3. Workstreams that need a change
append a note here and code against the proposed shape behind their own service until CA3 lands
an additive, reviewed migration.

## CA2 — `User.passwordHash` (and optional `passwordUpdatedAt`)

**Why.** The `LocalIdentityProvider` implements real scrypt password auth, but the frozen `User`
model has `totpSeedCipher`, `recoveryCodesHash`, and `externalId` — no column to persist the
password hash. TOTP + recovery codes persist today against the real columns; only the password
factor lacks storage.

**Proposed (additive, portable, nullable — safe for existing rows):**

```prisma
model User {
  // ... existing fields ...
  passwordHash      String?   // scrypt self-describing string: "scrypt$logN$r$p$saltHex$hashHex"
  passwordUpdatedAt DateTime? // optional: for rotation/expiry policy
}
```

**How CA2 codes against it now.** `UserAuthRow.passwordHash` is typed optional; `authenticate()`
reads `user.passwordHash` and verifies via `verifyPassword()`. With the column absent, a user has
no stored hash and cannot log in by password (the demo uses `OPENVALUE_DEV_AUTOLOGIN=1`, which
issues a session without a password). Password hashing/verification (`src/server/auth/password.ts`)
is fully implemented and unit-tested independent of persistence. Once the column exists, set it via
`repo.updateById("User", ws, id, { passwordHash })` — no other CA2 code changes are required.

**Impact if not landed.** Password *login* has nowhere to store the hash (TOTP, recovery codes,
PATs, sessions, SSO/SCIM stubs, and dev-autologin all work today). No security regression: the gap
is a missing feature (interactive password login), not a weakened control.

---

## RESOLVED (Wave-1 stabilizer, 2026-07-02)

`User.passwordHash String?` and `User.passwordUpdatedAt DateTime?` were added to `prisma/schema.prisma`
(additive, nullable, portable). `npm run db:setup` + `prisma generate` applied; `db:check` passes;
typecheck + full suite (204/204) green. No CA2 code changes were required — `authenticate()` already
reads `user.passwordHash`, and rows can now persist it via `repo.updateById("User", ws, id, { passwordHash })`.
The stale "frozen User model has no passwordHash column" comment in `localIdentityProvider.ts` is now
outdated but harmless (behavior unchanged).

---

## CA10 — money columns that hold large figures should be `BigInt` (not `Int`)

**Why.** Money is stored in minor units (blueprint C1). `Int` is 32-bit signed (max 2,147,483,647),
so any minor-unit figure above ~$21.4M overflows the column and Prisma throws P2023
("does not fit in an INT column"). This bites CRM ingest immediately: `Account.annualRevenueMinor`
for a mid-market/enterprise account ($52M revenue → 5.2B cents) cannot be stored. The same latent
risk applies to any large `*Minor Int` (e.g. a big `Opportunity.amountMinor`, portfolio
`annualBenefitMinor`, `annualRevenueMinor`).

**Proposed (additive, portable — Postgres `BigInt`, SQLite stores 64-bit already):**

```prisma
model Account { /* ... */ annualRevenueMinor BigInt? }
// and, when convenient, other large money columns: Opportunity.amountMinor,
// BusinessCaseSummary.annualBenefitMinor/annualInvestmentMinor/valueRealizedToDateMinor.
```
Note: Prisma maps `BigInt` to JS `bigint`; callers/serializers must `Number()`/`String()` at the
edges. If a blanket switch is undesirable, at minimum promote `Account.annualRevenueMinor`.

**How CA10 codes against it now.** `MockSalesforceConnector`/`MockHubSpotConnector` route annual
revenue through `revenueMinor()`, which OMITS a value that would overflow `Int` (returns
`undefined`) rather than crashing the sync. The Northwind CRM fixtures are kept under ~$21M so the
demo shows real revenue. Once the column is `BigInt`, drop the `INT32_MAX` guard in
`src/server/integrations/crm/mockCrm.ts` and remove the fixture ceiling.

**Impact if not landed.** CRM accounts with >$21.4M revenue silently lose the revenue figure
(annual-revenue field null). No crash, no cross-tenant/security impact — a fidelity gap only.

## CA10 — `SyncRun.detailsJson Json?` for structured per-row reject reasons

**Why.** `SyncRun` records `rowsRejected` but has no structured column for per-row reject reasons
(wrong-type / unmapped-metric / non-monotonic cursor). Backlog CA10 allows packing these into
`errorMessage` or a `details Json`.

**Proposed (additive, nullable):** `model SyncRun { /* ... */ detailsJson Json? }`

**How CA10 codes against it now.** `integrationService.withSyncRun` serializes
`{ rejects: [...] }` into the existing `errorMessage` string; `parseSyncRunRejects(run)` reads it
back. Once `detailsJson` exists, move the payload there and keep `errorMessage` for a summary line.

**Impact if not landed.** None functional — reject reasons are preserved (as JSON text in
`errorMessage`); the UI parses them today. A dedicated column is purely cleaner.
