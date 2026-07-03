import { describe, it, expect } from "vitest";
import { createScheduler } from "./scheduler";

describe("createScheduler", () => {
  it("runs an enqueued job off-stack and completes it on drain", async () => {
    const s = createScheduler();
    const order: string[] = [];
    order.push("before");
    s.enqueue("job", () => {
      order.push("job");
    });
    // job has not run synchronously
    expect(order).toEqual(["before"]);
    await s.drain();
    expect(order).toEqual(["before", "job"]);
    s.stop();
  });

  it("awaits async jobs and jobs that enqueue further jobs", async () => {
    const s = createScheduler();
    const done: number[] = [];
    s.enqueue("a", async () => {
      await Promise.resolve();
      done.push(1);
      s.enqueue("b", () => {
        done.push(2);
      });
    });
    await s.drain();
    expect(done.sort()).toEqual([1, 2]);
    s.stop();
  });

  it("routes job errors to onError without throwing across the boundary", async () => {
    const errors: string[] = [];
    const s = createScheduler({ onError: (name) => errors.push(name) });
    s.enqueue("boom", () => {
      throw new Error("kaboom");
    });
    await expect(s.drain()).resolves.toBeUndefined();
    expect(errors).toEqual(["boom"]);
    s.stop();
  });

  it("stops accepting work after stop()", async () => {
    const s = createScheduler();
    let ran = false;
    s.stop();
    s.enqueue("late", () => {
      ran = true;
    });
    await s.drain();
    expect(ran).toBe(false);
  });

  it("runs interval jobs and cancels cleanly", async () => {
    const s = createScheduler();
    let ticks = 0;
    const cancel = s.setIntervalJob("tick", 1, () => {
      ticks += 1;
    });
    await new Promise((r) => setTimeout(r, 15));
    cancel();
    await s.drain();
    const settled = ticks;
    expect(settled).toBeGreaterThan(0);
    await new Promise((r) => setTimeout(r, 10));
    expect(ticks).toBe(settled); // no further ticks after cancel
    s.stop();
  });
});
