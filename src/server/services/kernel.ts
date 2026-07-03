/**
 * The mutation kernel — the single implementation of the blueprint §B.3 write pipeline that
 * every service mutation runs through, in this exact order:
 *
 *   authorize (can()) → validate (Zod) → mutate (TenantRepo transaction)
 *                     → emit DomainEvent (same tx) → write AuditEvent (same tx) → return
 *
 * `opts.dryRun` executes the mutation inside the transaction to compute real effects, then
 * rolls it back and returns a `ProposedChange` instead of persisting — this is the seam the
 * CA11 agent stages writes through. (CA11 enriches the ProposedChange with the inverse
 * command + provenance; the kernel provides the forward diff + warnings.)
 *
 * Reads do NOT go through here; they call `can()` + a redacting serializer directly.
 */

import type { ZodType, ZodTypeDef } from "zod";
import { can, type AuthContext, type Permission, type AuthzObject } from "../auth/types";
import { ForbiddenError, ValidationError } from "./errors";
import { getRuntime, type ServiceRuntime } from "./runtime";
import type { TenantRepo } from "../db/tenantRepo";

export interface DomainEventInput {
  type: string;
  entityType: string;
  entityId: string;
  payload: Record<string, unknown>;
}

/** Lightweight ProposedChange returned on `dryRun`. CA11 extends `inverseCommand`. */
export interface ProposedChange<TResult = unknown> {
  proposed: true;
  action: string;
  result: TResult;
  events: DomainEventInput[];
  warnings: string[];
}

export interface MutationOpts {
  dryRun?: boolean;
  idempotencyKey?: string;
}

export interface MutationSpec<TArgs, TResult> {
  ctx: AuthContext;
  /** Permission required to perform this mutation. */
  permission: Permission;
  /** Object the permission is checked against (null for create-on-tenant operations). */
  object?: AuthzObject | null;
  /** Stable audit action name, e.g. "business_case.create". */
  action: string;
  /** Audit object type (defaults to `object?.type`). */
  auditObjectType?: string;
  /** Zod schema validating the raw args. Input type is unconstrained (schemas may use defaults). */
  schema: ZodType<TArgs, ZodTypeDef, unknown>;
  rawArgs: unknown;
  /**
   * The actual mutation, run inside a transaction with a tx-bound repo. Returns the result,
   * the id of the primary object (for audit), the DomainEvents to emit, optional warnings,
   * and optional before/after references for the audit record.
   */
  mutate: (tx: TenantRepo, args: TArgs, rt: ServiceRuntime) => Promise<{
    result: TResult;
    objectId?: string;
    events: DomainEventInput[];
    warnings?: string[];
    beforeRef?: string;
    afterRef?: string;
  }>;
}

/** Internal sentinel used to roll back a dryRun transaction after computing effects. */
class DryRunRollback<T> extends Error {
  constructor(readonly payload: ProposedChange<T>) {
    super("dryRun");
  }
}

export async function runMutation<TArgs, TResult>(
  spec: MutationSpec<TArgs, TResult>,
  opts: MutationOpts = {},
): Promise<TResult | ProposedChange<TResult>> {
  const rt = getRuntime();

  // 1. authorize
  if (!can(spec.ctx, spec.permission, spec.object ?? null)) {
    // Audit the denial (best-effort, outside the aborted mutation tx).
    await rt.audit
      .write(
        rt.repo,
        {
          workspaceId: spec.ctx.workspaceId,
          actorType: spec.ctx.principal.type,
          actorId: spec.ctx.principal.id,
          onBehalfOf: spec.ctx.principal.onBehalfOf ?? null,
          action: spec.action,
          objectType: spec.auditObjectType ?? spec.object?.type ?? null,
          objectId: spec.object?.id ?? null,
          outcome: "denied",
          reasonCode: "forbidden",
          surface: spec.ctx.via,
          scopesUsed: spec.ctx.scopes.join(" ") || null,
        },
        { clock: rt.clock, idGen: rt.idGen },
      )
      .catch(() => undefined);
    throw new ForbiddenError(spec.permission, spec.object?.type);
  }

  // 2. validate
  const parsed = spec.schema.safeParse(spec.rawArgs);
  if (!parsed.success) {
    throw new ValidationError(`invalid args for ${spec.action}`, parsed.error.flatten());
  }
  const args = parsed.data;

  // 3-6. mutate + emit + audit, atomically.
  try {
    return await rt.repo.transaction(async (tx) => {
      const out = await spec.mutate(tx, args, rt);

      // 4. emit DomainEvents in the same tx
      for (const ev of out.events) {
        await tx.create("DomainEvent", spec.ctx.workspaceId, {
          id: rt.idGen.next(),
          type: ev.type,
          entityType: ev.entityType,
          entityId: ev.entityId,
          payloadJson: ev.payload,
          dispatched: false,
        });
      }

      // 5. write AuditEvent in the same tx
      await rt.audit.write(
        tx,
        {
          workspaceId: spec.ctx.workspaceId,
          actorType: spec.ctx.principal.type,
          actorId: spec.ctx.principal.id,
          onBehalfOf: spec.ctx.principal.onBehalfOf ?? null,
          action: spec.action,
          objectType: spec.auditObjectType ?? spec.object?.type ?? null,
          objectId: out.objectId ?? spec.object?.id ?? null,
          outcome: "success",
          surface: spec.ctx.via,
          scopesUsed: spec.ctx.scopes.join(" ") || null,
          beforeRef: out.beforeRef ?? null,
          afterRef: out.afterRef ?? null,
        },
        { clock: rt.clock, idGen: rt.idGen },
      );

      // dryRun: roll everything back, surface the computed ProposedChange.
      if (opts.dryRun) {
        throw new DryRunRollback<TResult>({
          proposed: true,
          action: spec.action,
          result: out.result,
          events: out.events,
          warnings: out.warnings ?? [],
        });
      }

      return out.result;
    });
  } catch (err) {
    if (err instanceof DryRunRollback) {
      return err.payload as ProposedChange<TResult>;
    }
    throw err;
  }
}

/** Type guard for callers that accept either a persisted result or a staged change. */
export function isProposedChange<T>(v: T | ProposedChange<T>): v is ProposedChange<T> {
  return typeof v === "object" && v !== null && (v as { proposed?: unknown }).proposed === true;
}
