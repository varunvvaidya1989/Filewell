import "server-only";
import { z } from "zod";
import { db, now, type SchedException, type SchedHours, type SchedResource, type SchedService } from "@/lib/db";
import { newId } from "@/lib/ids";
import { HttpError } from "@/lib/api";
import { getConnectionFor, listConnections } from "@/lib/connections";
import { openAlerts } from "@/lib/alerts";
import { getSettings } from "@/lib/agent/providers/scheduler/store";
import { hhmm, isLocalDate, parseHhmm } from "@/lib/agent/providers/scheduler/time";
import { planFor } from "@/lib/plans";

/** The owner's scheduler setup screen: read everything, save it back in one transaction. */

export function schedulerSetup(assistantId: string) {
  const conn = db();
  const services = conn.prepare("SELECT * FROM sched_services WHERE assistant_id = ? ORDER BY active DESC, sort, created_at").all(assistantId) as SchedService[];
  const links = conn
    .prepare("SELECT sr.service_id, sr.resource_id FROM sched_service_resources sr JOIN sched_services s ON s.id = sr.service_id WHERE s.assistant_id = ?")
    .all(assistantId) as { service_id: string; resource_id: string }[];
  const draft = conn
    .prepare("SELECT id, status, evidence_summary, error, draft_json, created_at FROM sched_drafts WHERE assistant_id = ? AND status IN ('running','ready','failed') ORDER BY created_at DESC LIMIT 1")
    .get(assistantId) as { id: string; status: string; evidence_summary: string; error: string | null; draft_json: string; created_at: number } | undefined;
  return {
    settings: getSettings(assistantId),
    resources: conn.prepare("SELECT * FROM sched_resources WHERE assistant_id = ? ORDER BY active DESC, sort, created_at").all(assistantId) as SchedResource[],
    services: services.map((s) => ({ ...s, aliases: safeList(s.aliases), resource_ids: links.filter((l) => l.service_id === s.id).map((l) => l.resource_id) })),
    hours: (conn.prepare("SELECT * FROM sched_hours WHERE assistant_id = ? ORDER BY resource_id, weekday, open_min").all(assistantId) as SchedHours[]).map((h) => ({
      ...h,
      open: hhmm(h.open_min),
      close: hhmm(h.close_min),
    })),
    exceptions: conn.prepare("SELECT * FROM sched_exceptions WHERE assistant_id = ? ORDER BY date_from").all(assistantId) as SchedException[],
    connections: listConnections(assistantId, "calendar"),
    draft: draft ? { ...draft, draft: JSON.parse(draft.draft_json) as unknown, draft_json: undefined } : null,
    alerts: openAlerts(assistantId),
  };
}

function safeList(s: string): string[] {
  try {
    const v = JSON.parse(s) as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

const hm = z.string().refine((s) => parseHhmm(s) != null, "Use HH:MM");
const key = z.string().min(1).max(64);
const note = z.string().max(300).nullable().optional();

export const setupInput = z.object({
  settings: z.object({
    min_notice_min: z.number().int().min(0).max(10080),
    booking_window_days: z.number().int().min(1).max(365),
    cancel_window_min: z.number().int().min(0).max(10080),
    slot_step_min: z.number().int().min(5).max(120),
    max_active_per_customer: z.number().int().min(1).max(20),
    hold_ttl_min: z.number().int().min(2).max(30),
    include_customer_name: z.boolean(),
    status: z.enum(["draft", "active"]),
  }),
  /** `key` is the id of an existing resource, or any new key (e.g. "new-1") that services refer to. */
  resources: z
    .array(
      z.object({
        key,
        name: z.string().trim().min(1).max(80),
        kind: z.enum(["staff", "room", "equipment"]),
        calendar_source: z.enum(["google", "filewell"]),
        connection_id: z.string().max(64).nullable(),
        calendar_id: z.string().max(300).nullable(),
        public_name: z.string().trim().max(80).nullable(),
        active: z.boolean(),
        review_note: note,
      }),
    )
    .max(50),
  services: z
    .array(
      z.object({
        key,
        name: z.string().trim().min(1).max(80),
        aliases: z.array(z.string().trim().min(1).max(60)).max(10),
        duration_min: z.number().int().min(5).max(600),
        buffer_before_min: z.number().int().min(0).max(240),
        buffer_after_min: z.number().int().min(0).max(240),
        price_text: z.string().trim().max(80).nullable(),
        bookable_online: z.boolean(),
        active: z.boolean(),
        resource_keys: z.array(key).max(50),
        review_note: note,
      }),
    )
    .max(100),
  hours: z.array(z.object({ resource_key: key.nullable(), weekday: z.number().int().min(0).max(6), open: hm, close: hm, review_note: note })).max(200),
  exceptions: z
    .array(
      z.object({
        resource_key: key.nullable(),
        date_from: z.string().refine(isLocalDate, "Use YYYY-MM-DD"),
        date_to: z.string().refine(isLocalDate, "Use YYYY-MM-DD"),
        open: hm.nullable(),
        close: hm.nullable(),
        note: z.string().max(200).nullable(),
      }),
    )
    .max(200),
});
export type SetupInput = z.infer<typeof setupInput>;

/**
 * Saves the whole setup. Existing rows are updated in place and missing ones switched off (bookings
 * point at them), never deleted. Hours and exceptions are replaced.
 */
export function saveSetup(assistantId: string, input: SetupInput) {
  const conn = db();
  const t = now();
  for (const r of input.resources) {
    if (r.calendar_source !== "google") continue;
    // Tenant check: the connection must belong to this assistant.
    if (!r.connection_id || !getConnectionFor(assistantId, r.connection_id, "calendar")) throw new HttpError(400, `Choose a connected Google account for ${r.name}`);
    if (!r.calendar_id) throw new HttpError(400, `Choose a calendar for ${r.name}`);
  }
  for (const h of input.hours) if (parseHhmm(h.close)! <= parseHhmm(h.open)!) throw new HttpError(400, "Closing time must be after opening time");
  for (const e of input.exceptions) {
    if (e.date_to < e.date_from) throw new HttpError(400, "An exception ends before it starts");
    if ((e.open == null) !== (e.close == null) || (e.open && e.close && parseHhmm(e.close)! <= parseHhmm(e.open)!)) throw new HttpError(400, "Give both times for special hours, or neither for a closure");
  }
  if (input.settings.status === "active") {
    const ok = input.services.some((s) => s.active && s.bookable_online) && input.resources.some((r) => r.active) && input.hours.some((h) => h.resource_key === null);
    if (!ok) throw new HttpError(400, "Add at least one service, one staff member or room, and opening hours before turning booking on");
  }

  conn.transaction(() => {
    const s = input.settings;
    conn
      .prepare(
        `INSERT INTO sched_settings (assistant_id, min_notice_min, booking_window_days, cancel_window_min, slot_step_min, max_active_per_customer, hold_ttl_min, include_customer_name, status, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(assistant_id) DO UPDATE SET min_notice_min = excluded.min_notice_min, booking_window_days = excluded.booking_window_days,
           cancel_window_min = excluded.cancel_window_min, slot_step_min = excluded.slot_step_min, max_active_per_customer = excluded.max_active_per_customer,
           hold_ttl_min = excluded.hold_ttl_min, include_customer_name = excluded.include_customer_name, status = excluded.status, updated_at = excluded.updated_at`,
      )
      .run(assistantId, s.min_notice_min, s.booking_window_days, s.cancel_window_min, s.slot_step_min, s.max_active_per_customer, s.hold_ttl_min, s.include_customer_name ? 1 : 0, s.status, t);

    const ownRes = new Set((conn.prepare("SELECT id FROM sched_resources WHERE assistant_id = ?").all(assistantId) as { id: string }[]).map((r) => r.id));
    const resIds = new Map<string, string>();
    conn.prepare("UPDATE sched_resources SET active = 0 WHERE assistant_id = ?").run(assistantId);
    input.resources.forEach((r, i) => {
      const id = ownRes.has(r.key) ? r.key : newId("res");
      resIds.set(r.key, id);
      const google = r.calendar_source === "google";
      const vals = [r.name, r.kind, r.calendar_source, google ? r.connection_id : null, google ? r.calendar_id : null, r.public_name || null, r.active ? 1 : 0, i, r.review_note ?? null] as const;
      if (ownRes.has(r.key))
        conn
          .prepare("UPDATE sched_resources SET name = ?, kind = ?, calendar_source = ?, connection_id = ?, calendar_id = ?, public_name = ?, active = ?, sort = ?, review_note = ? WHERE id = ? AND assistant_id = ?")
          .run(...vals, id, assistantId);
      else
        conn
          .prepare("INSERT INTO sched_resources (name, kind, calendar_source, connection_id, calendar_id, public_name, active, sort, review_note, id, assistant_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
          .run(...vals, id, assistantId, t);
    });
    const resolveRes = (k: string | null) => (k === null ? null : resIds.get(k) ?? (ownRes.has(k) ? k : undefined));

    const ownSvc = new Set((conn.prepare("SELECT id FROM sched_services WHERE assistant_id = ?").all(assistantId) as { id: string }[]).map((r) => r.id));
    conn.prepare("UPDATE sched_services SET active = 0 WHERE assistant_id = ?").run(assistantId);
    input.services.forEach((sv, i) => {
      const id = ownSvc.has(sv.key) ? sv.key : newId("svc");
      const vals = [sv.name, JSON.stringify(sv.aliases), sv.duration_min, sv.buffer_before_min, sv.buffer_after_min, sv.price_text || null, sv.bookable_online ? 1 : 0, sv.active ? 1 : 0, i, sv.review_note ?? null] as const;
      if (ownSvc.has(sv.key))
        conn
          .prepare(
            "UPDATE sched_services SET name = ?, aliases = ?, duration_min = ?, buffer_before_min = ?, buffer_after_min = ?, price_text = ?, bookable_online = ?, active = ?, sort = ?, review_note = ? WHERE id = ? AND assistant_id = ?",
          )
          .run(...vals, id, assistantId);
      else
        conn
          .prepare(
            "INSERT INTO sched_services (name, aliases, duration_min, buffer_before_min, buffer_after_min, price_text, bookable_online, active, sort, review_note, id, assistant_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
          )
          .run(...vals, id, assistantId, t);
      conn.prepare("DELETE FROM sched_service_resources WHERE service_id = ?").run(id);
      for (const k of sv.resource_keys) {
        const rid = resolveRes(k);
        if (rid) conn.prepare("INSERT OR IGNORE INTO sched_service_resources (service_id, resource_id) VALUES (?, ?)").run(id, rid);
      }
    });

    conn.prepare("DELETE FROM sched_hours WHERE assistant_id = ?").run(assistantId);
    for (const h of input.hours) {
      const rid = resolveRes(h.resource_key);
      if (rid === undefined) continue;
      conn.prepare("INSERT INTO sched_hours (assistant_id, resource_id, weekday, open_min, close_min, review_note) VALUES (?, ?, ?, ?, ?, ?)").run(assistantId, rid, h.weekday, parseHhmm(h.open), parseHhmm(h.close), h.review_note ?? null);
    }
    conn.prepare("DELETE FROM sched_exceptions WHERE assistant_id = ?").run(assistantId);
    for (const e of input.exceptions) {
      const rid = resolveRes(e.resource_key);
      if (rid === undefined) continue;
      conn
        .prepare("INSERT INTO sched_exceptions (assistant_id, resource_id, date_from, date_to, open_min, close_min, note) VALUES (?, ?, ?, ?, ?, ?, ?)")
        .run(assistantId, rid, e.date_from, e.date_to, e.open ? parseHhmm(e.open) : null, e.close ? parseHhmm(e.close) : null, e.note);
    }
  })();
}

/** Scheduling is part of Actions: Growth and Agency plans (checked against the assistant owner's plan). */
export function requireSchedulerPlan(assistant: { user_id: string }) {
  const owner = db().prepare("SELECT plan FROM users WHERE id = ?").get(assistant.user_id) as { plan: string } | undefined;
  if (!planFor(owner?.plan).agentic) throw new HttpError(402, "Booking needs the Growth or Agency plan");
}
