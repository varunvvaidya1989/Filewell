import "server-only";
import { db, now, type Job } from "@/lib/db";
import { HANDLERS, reconcile } from "./handlers";
import { claim, complete, fail, reschedule, type JobKind } from "./queue";

/**
 * The in-process job runner (docs/design/agentic-assistant.md §5.1). Started once per server from
 * src/instrumentation.ts. Single machine only: before running more than one machine, see §5.2.
 */

const TICK_MS = 5_000;
const RECONCILE_MS = 60_000;
const CONCURRENCY = Number(process.env.JOB_CONCURRENCY) || 4;

/** Runs one claimed job to completion, recording success, retry or failure. */
export async function runJob(job: Job): Promise<void> {
  const handler = HANDLERS[job.kind as JobKind];
  let payload: Record<string, unknown> = {};
  try {
    payload = JSON.parse(job.payload) as Record<string, unknown>;
  } catch {
    /* bad payload: the handler gets {} */
  }
  if (!handler) {
    fail({ ...job, attempts: job.max_attempts }, `Unknown job kind ${job.kind}`);
    return;
  }
  try {
    const res = await handler.run(payload, job);
    if (res?.again) reschedule(job, res.again);
    else complete(job);
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    if (fail(job, message)) handler.onGiveUp?.(payload, message);
  }
}

/** Claims and runs every job that is due now, one at a time (used by tests and by the runner's tick). */
export async function runDue(worker = "test", at = now(), max = 100): Promise<number> {
  let n = 0;
  for (; n < max; n++) {
    const job = claim(worker, at);
    if (!job) break;
    await runJob(job);
  }
  return n;
}

type RunnerState = { timer: NodeJS.Timeout; running: Set<Promise<void>>; stopping: boolean; lastReconcile: number };

declare global {
  var __filewellJobs: RunnerState | undefined;
}

export function start() {
  if (globalThis.__filewellJobs) return;
  const worker = `w_${process.pid}_${Math.random().toString(36).slice(2, 8)}`;
  const state: RunnerState = { timer: undefined as unknown as NodeJS.Timeout, running: new Set(), stopping: false, lastReconcile: 0 };
  globalThis.__filewellJobs = state;
  db(); // open (and migrate) the database before the first tick

  const tick = () => {
    if (state.stopping) return;
    try {
      if (now() - state.lastReconcile >= RECONCILE_MS) {
        state.lastReconcile = now();
        reconcile();
      }
      while (state.running.size < CONCURRENCY) {
        const job = claim(worker);
        if (!job) break;
        const p = runJob(job).finally(() => state.running.delete(p));
        state.running.add(p);
      }
    } catch (e) {
      console.error("[jobs]", e);
    }
  };
  state.timer = setInterval(tick, TICK_MS);
  state.timer.unref?.();
  setTimeout(tick, 1_000).unref?.();

  // Fly sends SIGTERM on deploy (kill_timeout = 30 in fly.toml): stop claiming, let running jobs finish.
  process.once("SIGTERM", () => {
    void stop(20_000);
  });
}

export async function stop(waitMs = 20_000) {
  const state = globalThis.__filewellJobs;
  if (!state) return;
  state.stopping = true;
  clearInterval(state.timer);
  await Promise.race([Promise.allSettled([...state.running]), new Promise((r) => setTimeout(r, waitMs))]);
  globalThis.__filewellJobs = undefined;
}
