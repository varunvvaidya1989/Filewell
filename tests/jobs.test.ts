import { beforeEach, describe, expect, it } from "vitest";
import { db, type Job } from "@/lib/db";
import { backoffMs, cancelJob, claim, complete, enqueue, fail } from "@/lib/jobs/queue";
import { runDue, runJob } from "@/lib/jobs/runner";

const T = 1_800_000_000_000;
const jobs = () => db().prepare("SELECT * FROM jobs ORDER BY id").all() as Job[];

beforeEach(() => {
  db().prepare("DELETE FROM jobs").run();
});

describe("queue", () => {
  it("a job is claimed once; a second claim gets nothing", () => {
    enqueue("purge", {}, { runAt: T });
    const a = claim("w1", T);
    const b = claim("w2", T);
    expect(a).toMatchObject({ status: "running", locked_by: "w1", attempts: 1 });
    expect(b).toBeNull();
  });

  it("jobs aren't claimed before they're due", () => {
    enqueue("purge", {}, { runAt: T + 1000 });
    expect(claim("w", T)).toBeNull();
    expect(claim("w", T + 1000)).not.toBeNull();
  });

  it("a job whose lease ran out (the process died) is claimed again", () => {
    enqueue("purge", {}, { runAt: T, leaseMs: 60_000 });
    expect(claim("w1", T)).not.toBeNull();
    expect(claim("w2", T + 59_000)).toBeNull();
    expect(claim("w2", T + 61_000)).toMatchObject({ locked_by: "w2", attempts: 2 });
  });

  it("claims the earliest due job first", () => {
    enqueue("purge", { n: 2 }, { runAt: T + 10 });
    enqueue("purge", { n: 1 }, { runAt: T });
    expect(JSON.parse(claim("w", T + 10)!.payload)).toEqual({ n: 1 });
  });

  it("a dedupe key keeps one job, updated with the latest payload and time", () => {
    enqueue("hold_expiry", { v: 1 }, { dedupeKey: "hold:b1", runAt: T });
    enqueue("hold_expiry", { v: 2 }, { dedupeKey: "hold:b1", runAt: T + 5 });
    const rows = jobs();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ payload: '{"v":2}', run_at: T + 5, status: "queued" });
  });

  it("a duplicate enqueue during a run isn't lost: the run finishes, then the job runs again with the new payload", () => {
    enqueue("hold_expiry", { v: 1 }, { dedupeKey: "k", runAt: T });
    const running = claim("w", T)!;
    enqueue("hold_expiry", { v: 2 }, { dedupeKey: "k", runAt: T });
    expect(jobs()[0]).toMatchObject({ status: "running", payload: '{"v":2}' });
    complete(running);
    expect(jobs()[0]).toMatchObject({ status: "queued", payload: '{"v":2}', attempts: 0 });
    const next = claim("w", T + 1)!;
    expect(next.payload).toBe('{"v":2}');
    complete(next);
    expect(jobs()[0]).toMatchObject({ status: "done" });
  });

  it("a failing run with a newer payload queued runs the new one instead of retrying or giving up", () => {
    enqueue("hold_expiry", { v: 1 }, { dedupeKey: "k", runAt: T, maxAttempts: 1 });
    const running = claim("w", T)!;
    enqueue("hold_expiry", { v: 2 }, { dedupeKey: "k", runAt: T, maxAttempts: 1 });
    expect(fail(running, "boom", T)).toBe(false);
    expect(jobs()[0]).toMatchObject({ status: "queued", payload: '{"v":2}', attempts: 0 });
  });

  it("cancel stops a queued job", () => {
    enqueue("hold_expiry", {}, { dedupeKey: "k", runAt: T });
    cancelJob("k");
    expect(claim("w", T)).toBeNull();
  });

  it("failures back off, then give up after max attempts", () => {
    expect([1, 2, 3, 4].map(backoffMs)).toEqual([30_000, 60_000, 120_000, 240_000]);
    expect(backoffMs(20)).toBe(3_600_000);
    enqueue("purge", {}, { runAt: T, maxAttempts: 2 });
    const first = claim("w", T)!;
    expect(fail(first, "boom", T)).toBe(false);
    expect(jobs()[0]).toMatchObject({ status: "queued", run_at: T + 30_000, last_error: "boom" });
    const second = claim("w", T + 30_000)!;
    expect(fail(second, "boom again", T + 30_000)).toBe(true);
    expect(jobs()[0]).toMatchObject({ status: "failed" });
  });

  it("complete marks it done", () => {
    enqueue("purge", {}, { runAt: T });
    complete(claim("w", T)!);
    expect(jobs()[0].status).toBe("done");
  });
});

describe("runner", () => {
  it("runs due jobs and records the outcome", async () => {
    enqueue("hold_expiry", { assistantId: "nope", bookingId: "nope" }, { runAt: T });
    expect(await runDue("w", T)).toBe(1);
    expect(jobs()[0].status).toBe("done");
  });

  it("an unknown kind fails without retrying", async () => {
    db().prepare("INSERT INTO jobs (kind, payload, run_at, created_at, updated_at) VALUES ('mystery', '{}', ?, ?, ?)").run(T, T, T);
    await runJob(claim("w", T)!);
    expect(jobs()[0]).toMatchObject({ status: "failed", last_error: expect.stringContaining("Unknown job kind") });
  });

  it("recurring jobs run again on the same row", async () => {
    enqueue("purge", {}, { dedupeKey: "purge", runAt: T });
    await runJob(claim("w", T)!);
    const [row] = jobs();
    expect(row.status).toBe("queued");
    expect(row.run_at).toBeGreaterThan(Date.now() + 86_000_000);
    expect(jobs()).toHaveLength(1);
  });
});
