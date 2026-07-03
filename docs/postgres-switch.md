# Postgres switch

OpenValue runs on SQLite for the one-command offline demo, but the schema is written to a
strictly portable subset so a single provider change moves it to Postgres with **no schema
edits**. This document is the operator checklist. (Owned by CA1; CA3 keeps the schema notes
in sync, CA2 owns `prisma/rls.sql`.)

## Why it just works

The canonical schema (`prisma/schema.prisma`) uses only portable Prisma scalar types —
`String, Int, Float, Boolean, DateTime, Json` — with:

- **No `@db.*` native type attributes** (asserted by `npm run db:check`).
- **No native `enum` blocks** — enums are `String` fields + app-level Zod unions, chosen so
 they promote losslessly to native Postgres enums later if desired.
- **No scalar list fields** (`Type[]`) — join tables instead.
- **Money as `Int` minor units** — no `Decimal` dependency; optional `Decimal` promotion is
 documented below.
- **No DB-side JSON operators in app code** — all JSON logic runs in TypeScript, so `Json`
 behaves identically whether backed by SQLite TEXT or Postgres `jsonb`.

## Switch steps

1. **Point the datasource at Postgres.** In `prisma/schema.prisma`:
 ```prisma
 datasource db { provider = "postgresql" url = env("DATABASE_URL") }
 ```
2. **Set `DATABASE_URL`** to your Postgres connection string (`.env`).
3. **Apply the schema:**
 ```bash
 npx prisma migrate deploy # or: prisma db push for a fresh database
 npx prisma generate
 ```
4. **Apply row-level security** (Postgres only — a no-op on SQLite, so it is never run in the
 demo):
 ```bash
 psql "$DATABASE_URL" -f prisma/rls.sql
 ```
 RLS policies enforce tenant isolation on `workspaceId` at the database layer, in defense of
 the application-layer `TenantRepo`. (DDL owned by CA2.)
5. **Re-seed** if this is a fresh database: `npm run seed`.

## Optional production promotions (not required)

- **Money precision:** `Int` minor units are exact and portable. If a downstream consumer
 needs decimal storage, promote money columns to `Decimal @db.Decimal(20,4)` in a Postgres-
 only migration. The valuation engine already works in integers; only the persistence type
 changes.
- **Native enums:** the `String` enum values were chosen to map 1:1 onto Postgres enums. A
 later migration can `CREATE TYPE... AS ENUM (...)` and alter the columns.
- **Durable job queue:** the in-process scheduler (`src/server/jobs/scheduler.ts`) does not
 survive multi-instance deployments. Swap the `Scheduler` implementation for a durable queue
 (pg-boss / Redis) behind the same interface — no caller changes (blueprint R14).

## Verification

Run `npm run db:check` before and after the switch — it asserts the portability invariants
above so a non-portable feature can never silently land in the schema.
