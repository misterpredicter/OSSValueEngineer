/**
 * CA2 DomainEvent outbox suite: handler registry, exactly-once dispatch (mark dispatched only when
 * all handlers succeed), wildcard handlers, and retry-on-failure. Uses the in-memory FakeRepo.
 */

import { afterEach, describe, expect, it } from "vitest";
import { fakeRepo } from "../../../tests/fixtures/ca2FakeRepo";
import { fixedClock } from "@/lib/clock";
import { seededIdGen } from "@/lib/ids";
import {
  dispatchWorkspace,
  registerDomainEventHandler,
  resetDomainEventHandlers,
} from "./outbox";
import type { DomainEventRecord } from "./types";

const WS = "ws-events";
const deps = { clock: fixedClock(), idGen: seededIdGen("ev") };

afterEach(() => resetDomainEventHandlers());

function seedEvent(repo: ReturnType<typeof fakeRepo>, id: string, type: string): void {
  repo.seed("DomainEvent", [
    { id, workspaceId: WS, type, entityType: "BusinessCase", entityId: "bc1", payloadJson: {}, dispatched: false, createdAt: new Date() },
  ]);
}

describe("dispatchWorkspace", () => {
  it("runs the registered handler and marks the event dispatched exactly once", async () => {
    const repo = fakeRepo();
    seedEvent(repo, "e1", "business_case.created");
    const seen: DomainEventRecord[] = [];
    registerDomainEventHandler("business_case.created", async (ev) => {
      seen.push(ev);
    });

    const n1 = await dispatchWorkspace(repo, WS, deps);
    expect(n1).toBe(1);
    expect(seen).toHaveLength(1);
    expect(repo.all("DomainEvent")[0]!.dispatched).toBe(true);

    // A second sweep dispatches nothing (already dispatched).
    const n2 = await dispatchWorkspace(repo, WS, deps);
    expect(n2).toBe(0);
    expect(seen).toHaveLength(1);
  });

  it("delivers to wildcard handlers for every type", async () => {
    const repo = fakeRepo();
    seedEvent(repo, "e1", "type.a");
    seedEvent(repo, "e2", "type.b");
    const types: string[] = [];
    registerDomainEventHandler("*", async (ev) => {
      types.push(ev.type);
    });
    await dispatchWorkspace(repo, WS, deps);
    expect(types.sort()).toEqual(["type.a", "type.b"]);
  });

  it("leaves an event undispatched when a handler throws (retry semantics)", async () => {
    const repo = fakeRepo();
    seedEvent(repo, "e1", "flaky");
    let attempts = 0;
    registerDomainEventHandler("flaky", async () => {
      attempts += 1;
      if (attempts === 1) throw new Error("boom");
    });

    const errors: unknown[] = [];
    const n1 = await dispatchWorkspace(repo, WS, { ...deps, onError: (_, e) => errors.push(e) });
    expect(n1).toBe(0);
    expect(repo.all("DomainEvent")[0]!.dispatched).toBe(false);
    expect(errors).toHaveLength(1);

    // Next sweep succeeds and marks it dispatched.
    const n2 = await dispatchWorkspace(repo, WS, deps);
    expect(n2).toBe(1);
    expect(repo.all("DomainEvent")[0]!.dispatched).toBe(true);
  });
});
