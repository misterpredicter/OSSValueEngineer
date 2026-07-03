/**
 * DomainEvent outbox types (CA2). Every service mutation emits `DomainEvent` rows inside the same
 * transaction as the write (see `services/kernel.ts`); the dispatcher below fans them out to
 * registered handlers exactly once. Handlers are registered by other workstreams: CA8 rebuilds
 * `BusinessCaseSummary`, CA9 delivers webhooks. The outbox pattern guarantees the event is durable
 * before any side effect runs, so a crash never loses an event and never double-commits a write.
 */

import type { TenantRepo } from "../db/tenantRepo";
import type { Clock } from "@/lib/clock";
import type { IdGen } from "@/lib/ids";

/** A persisted DomainEvent, as read from the outbox. */
export interface DomainEventRecord {
  id: string;
  workspaceId: string;
  type: string;
  entityType: string;
  entityId: string;
  payloadJson: unknown;
  dispatched: boolean;
  createdAt: Date;
}

/** Ambient dependencies a handler may use. The repo is workspace-agnostic; handlers scope by event.workspaceId. */
export interface HandlerContext {
  repo: TenantRepo;
  clock: Clock;
  idGen: IdGen;
}

/** A DomainEvent handler. Throwing leaves the event undispatched for retry (at-least-once). */
export type DomainEventHandler = (event: DomainEventRecord, ctx: HandlerContext) => Promise<void>;
