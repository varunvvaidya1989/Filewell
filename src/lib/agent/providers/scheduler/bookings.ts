import "server-only";
import crypto from "node:crypto";
import { db, now, type Booking, type SchedResource } from "@/lib/db";
import { newId } from "@/lib/ids";
import { getConnectionFor, usable } from "@/lib/connections";
import { raiseAlert, resolveAlert } from "@/lib/alerts";
import { cancelJob, enqueue } from "@/lib/jobs/queue";
import { findSlots, type Interval, type Slot } from "./availability";
import { CalendarError, deleteEvent, eventIdFor, freeBusy, upsertEvent } from "./google-calendar";
import type { SchedulerConfig } from "./store";

/**
 * Bookings are the source of truth; Google events are a copy written after the booking is saved.
 *  - A proposal holds the slot (status 'held'), so two customers can't be offered the same confirmation.
 *  - The overlap check and the insert run in one transaction (one writer, so no race on one machine).
 *  - Confirming is idempotent on the confirmation id (`bookings_idem`).
 *  - The Google event id comes from the booking id, so a retried write can't create a second event.
 */

export class BookingError extends Error {
  constructor(
    public code: "conflict" | "not_found" | "outside_rules" | "unavailable",
    message: string,
  ) {
    super(message);
    this.name = "BookingError";
  }
}

type Service = SchedulerConfig["services"][number];

const ACTIVE_SQL = "(status = 'confirmed' OR (status = 'held' AND hold_expires_at > @now))";

/** Held and confirmed bookings that block time on these resources. Test bookings only block the playground. */
function blockingBookings(resourceIds: string[], from: number, to: number, o: { includeTest: boolean; exclude?: string[]; at: number }): Booking[] {
  if (!resourceIds.length) return [];
  const rows = db()
    .prepare(
      `SELECT * FROM bookings WHERE resource_id IN (${resourceIds.map(() => "?").join(",")})
       AND block_start < @to AND block_end > @from AND ${ACTIVE_SQL}`,
    )
    .all(...resourceIds, { to, from, now: o.at }) as Booking[];
  return rows.filter((b) => (o.includeTest || !b.test) && !o.exclude?.includes(b.id));
}

/** Resources whose calendar can be read right now (Filewell's own calendar always can). */
export function readableResources(cfg: SchedulerConfig, ids: string[]): SchedResource[] {
  return cfg.resources.filter((r) => {
    if (!ids.includes(r.id)) return false;
    if (r.calendar_source === "filewell") return true;
    if (!r.connection_id || !r.calendar_id) return false;
    const c = getConnectionFor(r.assistant_id, r.connection_id, "calendar");
    return Boolean(c && usable(c.status));
  });
}

/** Busy time per resource: Filewell bookings plus Google free/busy. Throws CalendarError if Google can't answer. */
export async function busyFor(cfg: SchedulerConfig, resources: SchedResource[], from: number, to: number, o: { includeTest: boolean; exclude?: string[]; at?: number }) {
  const at = o.at ?? now();
  const busy: Record<string, Interval[]> = {};
  for (const r of resources) busy[r.id] = [];
  for (const b of blockingBookings(resources.map((r) => r.id), from, to, { ...o, at })) busy[b.resource_id]?.push({ start: b.block_start, end: b.block_end });
  const byConnection = new Map<string, SchedResource[]>();
  for (const r of resources)
    if (r.calendar_source === "google" && r.connection_id && r.calendar_id) byConnection.set(r.connection_id, [...(byConnection.get(r.connection_id) || []), r]);
  // Bookings being moved shouldn't block their own new time via their Google event.
  const excluded = o.exclude?.length ? (db().prepare(`SELECT * FROM bookings WHERE id IN (${o.exclude.map(() => "?").join(",")})`).all(...o.exclude) as Booking[]) : [];
  await Promise.all(
    [...byConnection].map(async ([connectionId, rs]) => {
      const cals = await freeBusy({ assistantId: cfg.settings.assistant_id, connectionId }, [...new Set(rs.map((r) => r.calendar_id!))], from, to);
      for (const r of rs)
        for (const iv of cals[r.calendar_id!] || []) {
          if (excluded.some((b) => b.resource_id === r.id && iv.start >= b.start_at && iv.end <= b.end_at)) continue;
          busy[r.id].push(iv);
        }
    }),
  );
  return busy;
}

export async function availableSlots(cfg: SchedulerConfig, service: Service, from: number, to: number, o: { tz: string; at: number; includeTest: boolean; resourceIds?: string[]; exclude?: string[]; limit?: number }): Promise<Slot[]> {
  const ids = o.resourceIds ? service.resourceIds.filter((id) => o.resourceIds!.includes(id)) : service.resourceIds;
  const resources = readableResources(cfg, ids);
  if (!resources.length) throw new BookingError("unavailable", "No calendar can be checked right now");
  const s = cfg.settings;
  // Pad the busy query by the buffers so a booking just outside the range still blocks its edge.
  const pad = (service.buffer_before_min + service.buffer_after_min + service.duration_min) * 60_000;
  const busy = await busyFor(cfg, resources, from - pad, to + pad, { includeTest: o.includeTest, exclude: o.exclude, at: o.at });
  return findSlots({
    tz: o.tz,
    now: o.at,
    rules: { minNoticeMin: s.min_notice_min, bookingWindowDays: s.booking_window_days, slotStepMin: s.slot_step_min },
    service: { durationMin: service.duration_min, bufferBeforeMin: service.buffer_before_min, bufferAfterMin: service.buffer_after_min },
    resourceIds: resources.map((r) => r.id),
    hours: cfg.hours,
    exceptions: cfg.exceptions,
    busy,
    from,
    to,
    limit: o.limit,
  });
}

// Customer-facing references: no 0/O, 1/I/L.
const REF_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export function newReference(): string {
  const bytes = crypto.randomBytes(6);
  const c = [...bytes].map((b) => REF_ALPHABET[b % REF_ALPHABET.length]).join("");
  return `${c.slice(0, 3)}-${c.slice(3)}`;
}

const blockOf = (service: Service, start: number) => ({
  start,
  end: start + service.duration_min * 60_000,
  blockStart: start - service.buffer_before_min * 60_000,
  blockEnd: start + (service.duration_min + service.buffer_after_min) * 60_000,
});

function overlapsActive(resourceId: string, blockStart: number, blockEnd: number, o: { includeTest: boolean; exclude?: string[]; at: number }): boolean {
  return blockingBookings([resourceId], blockStart, blockEnd, o).length > 0;
}

/** Customer's upcoming held or confirmed bookings (for the per-customer limit). */
export function activeCountFor(assistantId: string, phone: string, at = now()): number {
  return (
    db()
      .prepare(`SELECT COUNT(*) AS c FROM bookings WHERE assistant_id = @a AND customer_phone = @p AND start_at > @now AND test = 0 AND ${ACTIVE_SQL}`)
      .get({ a: assistantId, p: phone, now: at }) as { c: number }
  ).c;
}

/**
 * Holds a slot for a proposal. `slot.resourceIds` are the resources free at that time (from availableSlots);
 * the first one that has no overlapping Filewell booking inside the transaction wins.
 */
export function holdSlot(o: {
  cfg: SchedulerConfig;
  service: Service;
  slot: Slot;
  phone: string;
  name: string;
  conversationId: string | null;
  test: boolean;
  rescheduleOf?: Booking;
  at?: number;
}): Booking {
  const at = o.at ?? now();
  const conn = db();
  const b = blockOf(o.service, o.slot.start);
  const id = newId("bkg");
  return conn.transaction(() => {
    const exclude = o.rescheduleOf ? [o.rescheduleOf.id] : undefined;
    const resourceId = o.slot.resourceIds.find((r) => !overlapsActive(r, b.blockStart, b.blockEnd, { includeTest: o.test, exclude, at }));
    if (!resourceId) throw new BookingError("conflict", "That time was just taken");
    const resource = o.cfg.resources.find((r) => r.id === resourceId)!;
    for (let attempt = 0; ; attempt++) {
      try {
        conn
          .prepare(
            `INSERT INTO bookings (id, assistant_id, reference, service_id, resource_id, start_at, end_at, block_start, block_end, status,
               customer_phone, customer_name, conversation_id, hold_expires_at, ext_calendar_id, ext_event_id, sync_status, rescheduled_from, test, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'held', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(
            id,
            o.cfg.settings.assistant_id,
            `HLD-${newReference()}`,
            o.service.id,
            resourceId,
            b.start,
            b.end,
            b.blockStart,
            b.blockEnd,
            o.phone,
            o.name.slice(0, 80),
            o.conversationId,
            at + o.cfg.settings.hold_ttl_min * 60_000,
            resource.calendar_source === "google" ? resource.calendar_id : null,
            resource.calendar_source === "google" ? eventIdFor(id) : null,
            resource.calendar_source === "google" && !o.test ? "pending" : "not_applicable",
            o.rescheduleOf?.id ?? null,
            o.test ? 1 : 0,
            at,
            at,
          );
        break;
      } catch (e) {
        if (attempt < 3 && String(e).includes("UNIQUE")) continue;
        throw e;
      }
    }
    return conn.prepare("SELECT * FROM bookings WHERE id = ?").get(id) as Booking;
  })();
}

/** Frees a hold (proposal declined, expired or replaced). Confirmed bookings are never touched. */
export function releaseHold(assistantId: string, bookingId: string, status: "expired" | "cancelled" = "expired") {
  db()
    .prepare("UPDATE bookings SET status = ?, hold_expires_at = NULL, updated_at = ? WHERE id = ? AND assistant_id = ? AND status = 'held'")
    .run(status, now(), bookingId, assistantId);
}

export function getBooking(assistantId: string, id: string): Booking | null {
  return (db().prepare("SELECT * FROM bookings WHERE id = ? AND assistant_id = ?").get(id, assistantId) as Booking | undefined) || null;
}

export function byReference(assistantId: string, reference: string): Booking | null {
  const ref = reference.trim().toUpperCase().replace(/\s+/g, "");
  const withDash = /^[A-Z0-9]{6}$/.test(ref) ? `${ref.slice(0, 3)}-${ref.slice(3)}` : ref;
  return (db().prepare("SELECT * FROM bookings WHERE assistant_id = ? AND reference = ?").get(assistantId, withDash) as Booking | undefined) || null;
}

/** Upcoming held/confirmed bookings of one customer (identity-scoped: the phone comes from the verified identity). */
export function upcomingFor(assistantId: string, phone: string, o: { includeTest: boolean; at?: number }): Booking[] {
  const at = o.at ?? now();
  const rows = db()
    .prepare("SELECT * FROM bookings WHERE assistant_id = ? AND customer_phone = ? AND status = 'confirmed' AND end_at > ? ORDER BY start_at LIMIT 10")
    .all(assistantId, phone, at) as Booking[];
  return rows.filter((b) => o.includeTest || !b.test);
}

/**
 * Confirms a held booking. Idempotent on the confirmation id: a second call returns the same booking.
 * An expired hold is still confirmed if nobody took the time in the meantime.
 */
export function confirmHold(assistantId: string, holdId: string, idempotencyKey: string, at = now()): Booking {
  const conn = db();
  return conn.transaction(() => {
    const done = conn.prepare("SELECT * FROM bookings WHERE assistant_id = ? AND idempotency_key = ?").get(assistantId, idempotencyKey) as Booking | undefined;
    if (done) return done;
    const hold = getBooking(assistantId, holdId);
    if (!hold) throw new BookingError("not_found", "The held time is gone");
    if (hold.status === "held" || hold.status === "expired") {
      if (hold.status === "expired" || (hold.hold_expires_at ?? 0) <= at) {
        const exclude = [hold.id, ...(hold.rescheduled_from ? [hold.rescheduled_from] : [])];
        if (overlapsActive(hold.resource_id, hold.block_start, hold.block_end, { includeTest: Boolean(hold.test), exclude, at })) throw new BookingError("conflict", "That time was taken while waiting");
      }
    } else throw new BookingError("conflict", "That proposal can't be confirmed any more");

    let reference = newReference();
    if (hold.rescheduled_from) {
      // The new time keeps the customer's reference; the old row is cancelled under a suffixed one.
      const old = getBooking(assistantId, hold.rescheduled_from);
      if (!old || old.status !== "confirmed") throw new BookingError("conflict", "The original booking was already changed or cancelled");
      reference = old.reference;
      conn
        .prepare("UPDATE bookings SET status = 'cancelled', cancelled_at = ?, updated_at = ?, reference = ? WHERE id = ?")
        .run(at, at, `${old.reference}~${old.id.slice(-4)}`, old.id);
    }
    for (let attempt = 0; ; attempt++) {
      try {
        conn
          .prepare("UPDATE bookings SET status = 'confirmed', reference = ?, hold_expires_at = NULL, idempotency_key = ?, updated_at = ? WHERE id = ?")
          .run(reference, idempotencyKey, at, hold.id);
        break;
      } catch (e) {
        if (!hold.rescheduled_from && attempt < 3 && String(e).includes("UNIQUE")) {
          reference = newReference();
          continue;
        }
        throw e;
      }
    }
    return getBooking(assistantId, hold.id)!;
  })();
}

/** Customer cancellation. Idempotent: cancelling a cancelled booking returns it unchanged. */
export function cancelConfirmed(assistantId: string, bookingId: string, at = now()): Booking {
  const b = getBooking(assistantId, bookingId);
  if (!b) throw new BookingError("not_found", "Booking not found");
  if (b.status === "cancelled") return b;
  if (b.status !== "confirmed") throw new BookingError("conflict", "This booking can't be cancelled");
  db().prepare("UPDATE bookings SET status = 'cancelled', cancelled_at = ?, updated_at = ? WHERE id = ? AND status = 'confirmed'").run(at, at, bookingId);
  return getBooking(assistantId, bookingId)!;
}

// ---------------------------------------------------------------------------
// Calendar copy
// ---------------------------------------------------------------------------

export type SyncOp = "upsert" | "delete";

function eventBody(b: Booking, cfg: { serviceName: string; tz: string; includeName: boolean }) {
  return {
    // Minimal by default (DPDP): no phone, no symptoms; the name only if the owner turned it on.
    summary: `${cfg.serviceName}${cfg.includeName && b.customer_name ? ` · ${b.customer_name}` : ""} · Filewell ${b.reference}`,
    description: "Booked via the Filewell assistant. Customer details are in the Filewell dashboard.",
    start: b.start_at,
    end: b.end_at,
    timeZone: cfg.tz,
  };
}

/**
 * Writes one booking change to Google. On failure the booking stays as it is (it's the source of truth),
 * it's marked failed, and a retry job is queued with the same event id.
 */
export async function syncBooking(assistantId: string, bookingId: string, op: SyncOp, o: { tz: string; fromJob?: boolean } = { tz: "Asia/Kolkata" }): Promise<boolean> {
  const b = getBooking(assistantId, bookingId);
  if (!b || b.test || !b.ext_calendar_id || !b.ext_event_id) return true;
  const resource = db().prepare("SELECT * FROM sched_resources WHERE id = ? AND assistant_id = ?").get(b.resource_id, assistantId) as SchedResource | undefined;
  if (!resource?.connection_id) {
    markSync(b, "failed", "The calendar for this booking is no longer connected");
    return false;
  }
  const service = db().prepare("SELECT name FROM sched_services WHERE id = ?").get(b.service_id) as { name: string } | undefined;
  const settings = db().prepare("SELECT include_customer_name FROM sched_settings WHERE assistant_id = ?").get(assistantId) as { include_customer_name: number } | undefined;
  const ref = { assistantId, connectionId: resource.connection_id };
  try {
    if (op === "delete") await deleteEvent(ref, b.ext_calendar_id, b.ext_event_id);
    else await upsertEvent(ref, b.ext_calendar_id, b.ext_event_id, eventBody(b, { serviceName: service?.name || "Appointment", tz: o.tz, includeName: Boolean(settings?.include_customer_name) }));
    markSync(b, "synced", null);
    resolveAlert(`sync:${b.id}`);
    return true;
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    markSync(b, "failed", message);
    if (!o.fromJob) enqueue("sync_booking", { assistantId, bookingId, op, tz: o.tz }, { dedupeKey: `sync:${b.id}`, runAt: now() + 30_000, maxAttempts: 8 });
    if (e instanceof CalendarError && !e.retryable && e.status !== 401) {
      raiseAlert({ assistantId, kind: "sync_failed", dedupeKey: `sync:${b.id}`, message: `Booking ${b.reference} is saved in Filewell but couldn't be added to the calendar: ${message}` });
    }
    return false;
  }
}

function markSync(b: Booking, status: Booking["sync_status"], error: string | null) {
  db().prepare("UPDATE bookings SET sync_status = ?, sync_error = ?, updated_at = ? WHERE id = ?").run(status, error, now(), b.id);
}

/** Queues the hold's expiry, so an abandoned proposal frees the slot even if nobody answers. */
export function scheduleHoldExpiry(b: Booking) {
  if (b.status === "held" && b.hold_expires_at) enqueue("hold_expiry", { assistantId: b.assistant_id, bookingId: b.id }, { dedupeKey: `hold:${b.id}`, runAt: b.hold_expires_at + 1_000 });
}

export function cancelHoldExpiry(bookingId: string) {
  cancelJob(`hold:${bookingId}`);
}

/** Expires holds whose time is up (job handler and a safety sweep). */
export function expireHolds(at = now()): number {
  return db().prepare("UPDATE bookings SET status = 'expired', updated_at = ? WHERE status = 'held' AND hold_expires_at <= ?").run(at, at).changes;
}

export function listBookings(assistantId: string, o: { from?: number; limit?: number; includeCancelled?: boolean } = {}) {
  return db()
    .prepare(
      `SELECT b.*, s.name AS service_name, r.name AS resource_name FROM bookings b
       JOIN sched_services s ON s.id = b.service_id JOIN sched_resources r ON r.id = b.resource_id
       WHERE b.assistant_id = ? AND b.status IN (${o.includeCancelled ? "'confirmed','cancelled','completed','no_show'" : "'confirmed'"}) AND b.end_at >= ?
       ORDER BY b.start_at LIMIT ?`,
    )
    .all(assistantId, o.from ?? now() - 86_400_000, o.limit ?? 200) as (Booking & { service_name: string; resource_name: string })[];
}
