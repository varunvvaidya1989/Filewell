/**
 * Runs once per server start (Next.js instrumentation). Starts the background job runner on the
 * Node.js runtime: hold expiry, calendar sync retries, setup drafts, health checks, purge.
 * Set JOBS_ENABLED=0 to turn it off (tests, one-off scripts).
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs" && process.env.JOBS_ENABLED !== "0") {
    const { start } = await import("./lib/jobs/runner");
    start();
  }
}
