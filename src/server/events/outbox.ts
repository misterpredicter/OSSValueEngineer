/**
 * DomainEvent outbox dispatcher (CA2). Registry + sweep. Wiring:
 *   - services emit `DomainEvent{dispatched:false}` in the mutation tx (kernel).
 *   - `dispatchWorkspace` / `dispatchPending` read undispatched events in creation order, run every
 *     handler registered for the event type, then mark the event dispatched — but ONLY if all
 *     handlers succeeded (at-least-once; a failing handler leaves the event for the next sweep).
 *   - `startOutboxDispatcher` hooks CA1's in-process scheduler to sweep on an interval.
 *
 * The handler registry is module-global and additive: CA8 registers the summary rebuild, CA9
 * registers webhook delivery. Registration is idempotent per (type, handler).
 */

import type { Scheduler } from "../jobs/scheduler";
import type { TenantRepo } from "../db/tenantRepo";
import type { Clock } from "@/lib/clock";
import type { IdGen } from "@/lib/ids";
import type { DomainEventHandler, DomainEventRecord, HandlerContext } from "./types";

const registry = new Map<string, Set<DomainEventHandler>>();
/** Handlers registered for '*' see every event type (used by webhook delivery + tests). */
const WILDCARD = "*";

/** Register a handler for an event type (or '*' for all). Returns an unregister function. */
export function registerDomainEventHandler(type: string, handler: DomainEventHandler): () => void {
  let set = registry.get(type);
  if (!set) {
    set = new Set();
    registry.set(type, set);
  }
  set.add(handler);
  return () => {
    set?.delete(handler);
  };
}

/** Clear all handlers (test isolation). */
export function resetDomainEventHandlers(): void {
  registry.clear();
}

function handlersFor(type: string): DomainEventHandler[] {
  return [...(registry.get(type) ?? []), ...(registry.get(WILDCARD) ?? [])];
}

type DomainEventRow = DomainEventRecord;

/**
 * Dispatch all undispatched events for one workspace, oldest first. Returns the number of events
 * successfully dispatched. Handler errors are isolated per-event; a failed event stays undispatched.
 */
export async function dispatchWorkspace(
  repo: TenantRepo,
  workspaceId: string,
  deps: { clock: Clock; idGen: IdGen; onError?: (event: DomainEventRecord, err: unknown) => void },
): Promise<number> {
  const events = await repo.findMany<DomainEventRow>(
    "DomainEvent",
    workspaceId,
    { dispatched: false },
    { orderBy: { createdAt: "asc" } },
  );
  const ctx: HandlerContext = { repo, clock: deps.clock, idGen: deps.idGen };
  let dispatched = 0;
  for (const event of events) {
    const handlers = handlersFor(event.type);
    let ok = true;
    for (const h of handlers) {
      try {
        await h(event, ctx);
      } catch (err) {
        ok = false;
        deps.onError?.(event, err);
      }
    }
    if (ok) {
      await repo.updateById("DomainEvent", workspaceId, event.id, { dispatched: true });
      dispatched += 1;
    }
  }
  return dispatched;
}

/** Alias kept for callers that dispatch a single workspace's outbox. */
export const dispatchPending = dispatchWorkspace;

/** Distinct workspace ids that currently have undispatched events. */
async function pendingWorkspaces(repo: TenantRepo): Promise<string[]> {
  const rows = await repo.findManyChild<{ workspaceId: string }>("DomainEvent", { dispatched: false });
  return [...new Set(rows.map((r) => r.workspaceId))];
}

/** Sweep every workspace with pending events once. */
export async function dispatchAll(
  repo: TenantRepo,
  deps: { clock: Clock; idGen: IdGen; onError?: (event: DomainEventRecord, err: unknown) => void },
): Promise<number> {
  let total = 0;
  for (const ws of await pendingWorkspaces(repo)) {
    total += await dispatchWorkspace(repo, ws, deps);
  }
  return total;
}

/**
 * Hook the outbox onto CA1's scheduler: a recurring sweep of all workspaces. Returns a cancel fn.
 * CA9 calls this once at app boot after registering handlers.
 */
export function startOutboxDispatcher(
  scheduler: Scheduler,
  repo: TenantRepo,
  deps: { clock: Clock; idGen: IdGen; everyMs?: number; onError?: (event: DomainEventRecord, err: unknown) => void },
): () => void {
  return scheduler.setIntervalJob("domain-event-outbox", deps.everyMs ?? 1000, async () => {
    await dispatchAll(repo, deps);
  });
}
