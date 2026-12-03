import "server-only";
import { db, now, type Connection, type Job } from "@/lib/db";
import { raiseAlert } from "@/lib/alerts";
import { accessToken, ConnectionError } from "@/lib/connections";
import { expireHolds, getBooking, releaseHold, syncBooking, type SyncOp } from "@/lib/agent/providers/scheduler/bookings";
import { CalendarError, listCalendars } from "@/lib/agent/providers/scheduler/google-calendar";
import { runDraft } from "@/lib/agent/providers/scheduler/draft";
import { readHeader, SheetsError } from "@/lib/agent/providers/sheets/google-sheets";
import { headerFingerprint, listMappings, setMappingStatus } from "@/lib/agent/providers/sheets/mapping";
import { checkMcp } from "@/lib/agent/providers/mcp/health";
import { enqueue, type JobKind } from "./queue";

/** What each job kind does. A handler that throws is retried with backoff (see queue.fail). */

export const HEALTH_EVERY_MS = 15 * 60_000;

/** `run` may return the time the same job should run again (recurring work). */
type Handler = {
  run(payload: Record<string, unknown>, job: Job): Promise<void | { again: number }>;
  onGiveUp?(payload: Record<string, unknown>, error: string): void;
  leaseMs?: number;
};

export const HANDLERS: Record<JobKind, Handler> = {
  hold_expiry: {
    async run(p) {
      const b = getBooking(String(p.assistantId), String(p.bookingId));
      if (b?.status === "held" && (b.hold_expires_at ?? 0) <= now()) releaseHold(b.assistant_id, b.id);
    },
  },

  sync_booking: {
    async run(p) {
      const ok = await syncBooking(String(p.assistantId), String(p.bookingId), p.op as SyncOp, { tz: String(p.tz || "Asia/Kolkata"), fromJob: true });
      if (!ok) throw new Error("Calendar write failed");
    },
    onGiveUp(p, error) {
      const b = getBooking(String(p.assistantId), String(p.bookingId));
      if (b)
        raiseAlert({
          assistantId: b.assistant_id,
          kind: "sync_failed",
          dedupeKey: `sync:${b.id}`,
          message: `Booking ${b.reference} is saved in Filewell but couldn't be ${p.op === "delete" ? "removed from" : "added to"} the calendar (${error}). Please update the calendar by hand.`,
        });
    },
  },

  sched_draft: {
    leaseMs: 10 * 60_000,
    async run(p) {
      await runDraft(String(p.assistantId), String(p.draftId));
    },
    onGiveUp(p, error) {
      db().prepare("UPDATE sched_drafts SET status = 'failed', error = ? WHERE id = ? AND assistant_id = ?").run(error.slice(0, 300), String(p.draftId), String(p.assistantId));
    },
  },

  health_check: {
    async run(p) {
      const c = db().prepare("SELECT * FROM connections WHERE id = ?").get(String(p.connectionId)) as Connection | undefined;
      if (!c || c.status === "disabled") return;
      // MCP presets: list the tools again and compare with what was approved.
      if (c.provider === "mcp") {
        await checkMcp(c);
        return { again: now() + HEALTH_EVERY_MS };
      }
      if (c.status !== "needs_reconnect") {
        try {
          // A token refresh when due, then a cheap call; both record the outcome on the connection.
          await accessToken(c.assistant_id, c.id);
          if (c.purpose === "sheets") await checkSheets(c);
          else await listCalendars({ assistantId: c.assistant_id, connectionId: c.id });
        } catch (e) {
          if (!(e instanceof ConnectionError) && !(e instanceof CalendarError) && !(e instanceof SheetsError)) throw e;
        }
      }
      return { again: now() + HEALTH_EVERY_MS };
    },
  },

  purge: {
    async run() {
      const t = now();
      const conn = db();
      conn.prepare("DELETE FROM jobs WHERE status IN ('done','cancelled','failed') AND updated_at < ?").run(t - 14 * 86_400_000);
      conn.prepare("DELETE FROM oauth_states WHERE expires_at < ?").run(t);
      conn.prepare("DELETE FROM connect_links WHERE expires_at < ?").run(t - 7 * 86_400_000);
      conn.prepare("UPDATE tool_calls SET payload_enc = NULL WHERE payload_enc IS NOT NULL AND created_at < ?").run(t - 180 * 86_400_000);
      expireHolds(t);
      return { again: t + 86_400_000 };
    },
  },
};

/**
 * Sheets: each mapped tab must still open and have the headings the owner approved. A change takes
 * that sheet's tools offline (owner alert) until the owner saves the mapping again.
 */
async function checkSheets(c: Connection) {
  for (const m of listMappings(c.assistant_id)) {
    if (m.connection_id !== c.id || m.status !== "active") continue;
    try {
      const headers = await readHeader({ assistantId: c.assistant_id, connectionId: c.id }, m.spreadsheet_id, m.sheet_title, m.header_row);
      if (headerFingerprint(headers) !== m.header_fingerprint) setMappingStatus(m, "needs_review", "its column headings changed");
      else db().prepare("UPDATE sheet_mappings SET last_validated_at = ? WHERE id = ?").run(now(), m.id);
    } catch (e) {
      if (!(e instanceof SheetsError)) throw e;
      if (e.status === 403 || e.status === 404 || e.status === 400) setMappingStatus(m, "needs_review", "the spreadsheet or tab can't be opened (deleted, renamed or no longer shared)");
      // Anything else (Google down, token) is counted on the connection by the API call itself.
      else if (e.status === 401) return;
    }
  }
}

/**
 * Makes sure recurring work exists (runs every minute from the runner): a health check per Google
 * connection, a daily purge, and a sweep of holds whose expiry job was lost.
 */
export function reconcile(at = now()) {
  const conn = db();
  const missing = conn
    .prepare("SELECT c.id FROM connections c WHERE c.status != 'disabled' AND NOT EXISTS (SELECT 1 FROM jobs j WHERE j.dedupe_key = 'health:' || c.id AND j.status IN ('queued','running'))")
    .all() as { id: string }[];
  for (const c of missing) enqueue("health_check", { connectionId: c.id }, { dedupeKey: `health:${c.id}`, runAt: at + 60_000, maxAttempts: 1 });
  const purge = conn.prepare("SELECT 1 FROM jobs WHERE dedupe_key = 'purge' AND status IN ('queued','running')").get();
  if (!purge) enqueue("purge", {}, { dedupeKey: "purge", runAt: at + 3_600_000 });
  expireHolds(at);
}
