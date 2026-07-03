/**
 * In-process job scheduler abstraction. This is the ONLY background-job seam in the MVP
 * (no Redis, no external queue). It supports fire-and-forget enqueue, recurring interval
 * jobs, and an awaitable `drain()` so tests can deterministically wait for all pending
 * work to settle.
 *
 * Production note (blueprint R14): the interface is intentionally abstract so a durable
 * queue (Redis/pg-boss) can replace the implementation for multi-instance Postgres
 * deployments without touching callers.
 */

export type JobFn = () => void | Promise<void>;

export interface Scheduler {
  /** Run `fn` asynchronously, off the caller's stack. Errors are routed to `onError`. */
  enqueue(name: string, fn: JobFn): void;
  /** Run `fn` every `everyMs` ms. Returns a cancel function. Timer is unref'd. */
  setIntervalJob(name: string, everyMs: number, fn: JobFn): () => void;
  /** Resolve once every currently-pending enqueued job (and any they enqueue) has settled. */
  drain(): Promise<void>;
  /** Stop the scheduler: clear intervals and reject further enqueues. */
  stop(): void;
}

export interface SchedulerOptions {
  onError?: (jobName: string, err: unknown) => void;
}

export function createScheduler(opts: SchedulerOptions = {}): Scheduler {
  const pending = new Set<Promise<void>>();
  const intervals = new Set<ReturnType<typeof setInterval>>();
  let stopped = false;

  const onError =
    opts.onError ??
    ((name: string, err: unknown) => {
      // Default: surface but never throw across the async boundary.
      // eslint-disable-next-line no-console
      console.error(`[scheduler] job "${name}" failed:`, err);
    });

  function track(name: string, fn: JobFn): void {
    const p = Promise.resolve()
      .then(() => fn())
      .then(
        () => undefined,
        (err) => {
          onError(name, err);
        },
      );
    pending.add(p);
    void p.finally(() => {
      pending.delete(p);
    });
  }

  return {
    enqueue(name, fn) {
      if (stopped) return;
      track(name, fn);
    },
    setIntervalJob(name, everyMs, fn) {
      const handle = setInterval(() => {
        if (!stopped) track(name, fn);
      }, everyMs);
      // Do not keep the event loop alive for a timer (important for tests / graceful exit).
      if (typeof (handle as { unref?: () => void }).unref === "function") {
        (handle as { unref: () => void }).unref();
      }
      intervals.add(handle);
      return () => {
        clearInterval(handle);
        intervals.delete(handle);
      };
    },
    async drain() {
      // Jobs may enqueue further jobs; loop until the pending set is empty.
      while (pending.size > 0) {
        await Promise.all([...pending]);
      }
    },
    stop() {
      stopped = true;
      for (const h of intervals) clearInterval(h);
      intervals.clear();
    },
  };
}
