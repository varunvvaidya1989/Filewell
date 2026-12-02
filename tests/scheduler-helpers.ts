/** Scheduler fixtures: an active setup with two staff calendars kept in Filewell (or Google), and a tool context. */
import { db, now, type Assistant, type Conversation } from "@/lib/db";
import { newId } from "@/lib/ids";
import { localToUtc } from "@/lib/agent/providers/scheduler/time";
import type { ToolContext } from "@/lib/agent/types";

export const IST = "Asia/Kolkata";
/** Monday 7 Dec 2026. */
export const MON = "2026-12-07";
export const at = (date: string, hm: string) => {
  const [h, m] = hm.split(":").map(Number);
  return localToUtc(date, h * 60 + m, IST);
};

export type Sched = { r1: string; r2: string; haircut: string; colour: string };

/**
 * Hours Mon–Sat 10:00–18:00. r1 "Dr Mehta" (shown to customers) and r2 (not named).
 * Haircut 30 min (any resource), Colour 60 min (r2 only). Notice 60 min, cancel window 4 h, step 30.
 */
export function setupScheduler(assistantId: string, o: { google?: { connectionId: string; calendarId: string } } = {}): Sched {
  const conn = db();
  const t = now();
  conn
    .prepare(
      `INSERT OR REPLACE INTO sched_settings (assistant_id, min_notice_min, booking_window_days, cancel_window_min, slot_step_min, max_active_per_customer, hold_ttl_min, status, updated_at)
       VALUES (?, 60, 30, 240, 30, 2, 10, 'active', ?)`,
    )
    .run(assistantId, t);
  const r1 = newId("res"), r2 = newId("res");
  const g = o.google;
  conn
    .prepare("INSERT INTO sched_resources (id, assistant_id, name, kind, calendar_source, connection_id, calendar_id, public_name, sort, created_at) VALUES (?, ?, 'Dr Mehta', 'staff', ?, ?, ?, 'Dr Mehta', 0, ?)")
    .run(r1, assistantId, g ? "google" : "filewell", g?.connectionId ?? null, g?.calendarId ?? null, t);
  conn.prepare("INSERT INTO sched_resources (id, assistant_id, name, kind, calendar_source, sort, created_at) VALUES (?, ?, 'Chair 2', 'staff', 'filewell', 1, ?)").run(r2, assistantId, t);
  const haircut = newId("svc"), colour = newId("svc");
  conn
    .prepare("INSERT INTO sched_services (id, assistant_id, name, aliases, duration_min, price_text, created_at) VALUES (?, ?, 'Haircut', ?, 30, '₹300', ?)")
    .run(haircut, assistantId, JSON.stringify(["hair cut", "baal katwana"]), t);
  conn.prepare("INSERT INTO sched_services (id, assistant_id, name, duration_min, buffer_after_min, created_at) VALUES (?, ?, 'Colour', 60, 15, ?)").run(colour, assistantId, t);
  conn.prepare("INSERT INTO sched_service_resources (service_id, resource_id) VALUES (?, ?)").run(colour, r2);
  for (let wd = 1; wd <= 6; wd++) conn.prepare("INSERT INTO sched_hours (assistant_id, weekday, open_min, close_min) VALUES (?, ?, 600, 1080)").run(assistantId, wd);
  return { r1, r2, haircut, colour };
}

export function toolCtx(assistantId: string, conversationId: string, o: { now?: number; phone?: string | null; channel?: ToolContext["channel"]; key?: string } = {}): ToolContext {
  const assistant = db().prepare("SELECT * FROM assistants WHERE id = ?").get(assistantId) as Assistant;
  const conversation = db().prepare("SELECT * FROM conversations WHERE id = ?").get(conversationId) as Conversation;
  const channel = o.channel ?? "whatsapp";
  return {
    assistant,
    conversation,
    channel,
    identity: o.phone ? { phone: o.phone, via: "whatsapp" } : null,
    locale: "en",
    timezone: IST,
    now: o.now ?? at(MON, "09:00"),
    signal: new AbortController().signal,
    turnId: newId("trn"),
    idempotencyKey: o.key,
    playground: channel === "app",
  };
}
