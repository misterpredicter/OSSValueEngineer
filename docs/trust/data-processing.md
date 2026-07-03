# Data-processing shape

A short, engineering-grounded description of how OpenValue processes data. This mirrors the
structure of a Data Processing Addendum so it can be adapted into one, but it is not itself a
contract.

## Roles

For a self-hosted OpenValue deployment, **you are the data controller and the data processor**. You
run the software on your own infrastructure. The OpenValue project authors do not receive, store, or
have access to any data you put into it.

## Categories of data

- **Business-case data:** frameworks, use cases, calculations, business cases, scenarios,
 measurements, and value summaries.
- **Account / CRM data:** accounts and opportunities synced from your CRM (mock connectors in the
 MVP; real connectors are your integration).
- **User and identity data:** user records, roles, sessions, personal access tokens, TOTP seeds
 (stored encrypted), and recovery codes (stored hashed).
- **External-collaborator data:** the email addresses of buyers who verify a shared link.

## Security controls implemented today

- **Tenant isolation.** Every tenant-scoped row carries an immutable `workspaceId` set server-side.
 A single `TenantRepo` is the only module that touches the database; it scopes every read and
 stamps every write. A cross-tenant identifier returns **404, never 403**, so the API is not an
 existence oracle. On Postgres, row-level security DDL (`prisma/rls.sql`) enforces the same
 boundary at the database layer.
- **Authorization.** One `can()` decision gates every mutation, combining org roles and object-level
 ACL grants. Guests (shared-link holders) get object-scoped access only.
- **Field redaction.** Sensitive fields (financial, PII) are stripped **server-side** for viewers
 and external guests. The external share payload is a separate, curated projection — internal
 signals such as the ROI guardrail flag are never serialized to it.
- **Audit.** Every mutation appends to a hash-chained, per-workspace `AuditEvent` log with a
 monotonic sequence. `verifyChain()` detects tampering. Audit records store references, not raw
 secret or PII values.
- **Secrets.** Integration secrets are write-only through the API (a `hasSecret` flag and a last-4
 hint, no read-back) and are encrypted at rest with a per-workspace key derived via HKDF
 (AES-256-GCM). Logs and errors run through a secret redactor.
- **Outbound request safety.** Every user-influenced outbound request goes through one `safeFetch`
 guard: HTTPS-only, private/reserved/metadata IP ranges blocked at DNS-resolution time, with
 resolve-then-connect pinning and redirect re-validation (SSRF defense).

## Retention and deletion

Data lives in your database for as long as you keep it. A per-workspace retention policy field
exists on the schema for you to enforce. Deleting a workspace removes its tenant-scoped rows.
Suspending a user (including via the SCIM stub) revokes that user's tokens and sessions.

## Sub-processing

For a self-hosted deployment there are no OpenValue sub-processors. See
[`subprocessors.md`](subprocessors.md).
