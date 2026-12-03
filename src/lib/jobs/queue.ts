import "server-only";
import { db, now, type Job } from "@/lib/db";

/**
 * A SQLite job queue (docs/design/agentic-assistant.md §5.1). One machine and one writer: the claim is a
 * single UPDATE … RETURNING, so a job can't be handed to two workers, and a job whose lease ran out
 * (the process died) is claimed again.
 */

export type JobKind = "hold_expiry" | "sync_booking" | "sched_draft" | "health_check" | "purge";

export type EnqueueOpts = { runAt?: number; dedupeKey?: string; maxAttempts?: number; leaseMs?: number };

/**
 * Adds a job. With a dedupe key, an existing job with that key is reset to run again with the new
 * payload. If that job is running right now, only its payload is replaced: when the run (with the old
 * payload) ends, complete/fail/reschedule see the change and queue it again, so no request is lost.
 */
export function enqueue(kind: JobKind, payload: unknown, o: EnqueueOpts = {}): void {
  const t = now();
  db()
    .prepare(
      `INSERT INTO jobs (kind, dedupe_key, payload, run_at, status, attempts, max_attempts, lease_ms, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'queued', 0, ?, ?, ?, ?)
       ON CONFLICT(dedupe_key) DO UPDATE SET kind = excluded.kind, payload = excluded.payload,
         run_at = CASE WHEN jobs.status = 'running' THEN jobs.run_at ELSE excluded.run_at END,
         status = CASE WHEN jobs.status = 'running' THEN 'running' ELSE 'queued' END,
         attempts = CASE WHEN jobs.status = 'running' THEN jobs.attempts ELSE 0 END,
         max_attempts = excluded.max_attempts, lease_ms = excluded.lease_ms, last_error = NULL, updated_at = excluded.updated_at`,
    )
    .run(kind, o.dedupeKey ?? null, JSON.stringify(payload ?? {}), o.runAt ?? t, o.maxAttempts ?? 5, o.leaseMs ?? 60_000, t, t);
}

export function cancelJob(dedupeKey: string) {
  db().prepare("UPDATE jobs SET status = 'cancelled', updated_at = ? WHERE dedupe_key = ? AND status = 'queued'").run(now(), dedupeKey);
}

/** Claims the next due job for a worker, or null. */
export function claim(worker: string, at = now()): Job | null {
  return (
    (db()
      .prepare(
        `UPDATE jobs SET status = 'running', locked_by = ?, locked_until = ? + lease_ms, attempts = attempts + 1, updated_at = ?
         WHERE id = (SELECT id FROM jobs
                     WHERE run_at <= ? AND (status = 'queued' OR (status = 'running' AND locked_until < ?))
                     ORDER BY run_at, id LIMIT 1)
         RETURNING *`,
      )
      .get(worker, at, at, at, at) as Job | undefined) || null
  );
}

/** Queues a running job again at once when enqueue replaced its payload during the run. True if it did. */
function requeueIfChanged(job: Job, at: number): boolean {
  return (
    db()
      .prepare("UPDATE jobs SET status = 'queued', attempts = 0, run_at = ?, locked_by = NULL, locked_until = NULL, updated_at = ? WHERE id = ? AND status = 'running' AND payload != ?")
      .run(at, at, job.id, job.payload).changes > 0
  );
}

export function complete(job: Job) {
  const t = now();
  if (requeueIfChanged(job, t)) return;
  db().prepare("UPDATE jobs SET status = 'done', locked_by = NULL, locked_until = NULL, updated_at = ? WHERE id = ? AND status = 'running'").run(t, job.id);
}

/** Retry delay after a failure: 30 s, 1 min, 2 min, … up to 1 hour. */
export const backoffMs = (attempts: number) => Math.min(2 ** Math.max(0, attempts - 1) * 30_000, 3_600_000);

/** Records a failure: queued again with backoff, or 'failed' after max attempts. Returns true when it gave up. */
export function fail(job: Job, error: string, at = now()): boolean {
  // A newer request arrived during this run: run that one (from scratch) rather than retry or give up.
  if (requeueIfChanged(job, at)) return false;
  const gaveUp = job.attempts >= job.max_attempts;
  db()
    .prepare("UPDATE jobs SET status = ?, run_at = ?, last_error = ?, locked_by = NULL, locked_until = NULL, updated_at = ? WHERE id = ?")
    .run(gaveUp ? "failed" : "queued", gaveUp ? job.run_at : at + backoffMs(job.attempts), error.slice(0, 500), at, job.id);
  return gaveUp;
}

/** Recurring jobs: the same row runs again at `runAt` (after it finished). */
export function reschedule(job: Job, runAt: number) {
  if (requeueIfChanged(job, now())) return;
  db()
    .prepare("UPDATE jobs SET status = 'queued', run_at = ?, attempts = 0, last_error = NULL, locked_by = NULL, locked_until = NULL, updated_at = ? WHERE id = ?")
    .run(runAt, now(), job.id);
}
