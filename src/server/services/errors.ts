/**
 * Domain-service error taxonomy. CA9 owns the HTTP/RFC-9457 mapping in `src/server/errors.ts`;
 * these are the transport-agnostic errors the service layer throws. Each carries a stable
 * `code` so adapters can map to status codes without string-matching messages.
 *
 * Tenancy rule (blueprint §B.3): a cross-workspace id is surfaced as `NotFoundError` (404),
 * never as a permission error — no existence oracle.
 */

export type ServiceErrorCode =
  | "not_found"
  | "forbidden"
  | "validation"
  | "conflict"
  | "invariant";

export class ServiceError extends Error {
  readonly code: ServiceErrorCode;
  readonly details?: unknown;
  constructor(code: ServiceErrorCode, message: string, details?: unknown) {
    super(message);
    this.name = "ServiceError";
    this.code = code;
    this.details = details;
  }
}

/** 404. Also the mapped result of any cross-tenant access. */
export class NotFoundError extends ServiceError {
  constructor(objectType: string, id?: string) {
    super("not_found", id ? `${objectType} not found: ${id}` : `${objectType} not found`);
    this.name = "NotFoundError";
  }
}

/** 403 — authorization denied (NOT used for cross-tenant; that is 404). */
export class ForbiddenError extends ServiceError {
  constructor(permission: string, objectType?: string) {
    super("forbidden", objectType ? `permission "${permission}" denied on ${objectType}` : `permission "${permission}" denied`);
    this.name = "ForbiddenError";
  }
}

/** 422 — input failed validation. `details` carries the Zod flatten() shape when available. */
export class ValidationError extends ServiceError {
  constructor(message: string, details?: unknown) {
    super("validation", message, details);
    this.name = "ValidationError";
  }
}

/** 409 — a uniqueness or idempotency conflict. */
export class ConflictError extends ServiceError {
  constructor(message: string) {
    super("conflict", message);
    this.name = "ConflictError";
  }
}

/** 409/422 — a domain invariant would be violated (e.g. two realization scenarios, re-conversion). */
export class InvariantError extends ServiceError {
  constructor(message: string) {
    super("invariant", message);
    this.name = "InvariantError";
  }
}
