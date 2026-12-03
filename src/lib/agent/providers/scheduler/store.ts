import "server-only";
import { db, now, type SchedException, type SchedHours, type SchedResource, type SchedService, type SchedSettings } from "@/lib/db";
import type { ExceptionRule, HoursRule } from "./availability";

/** Reading the scheduler's setup. Every query is scoped to one assistant (§6.2). */

export const DEFAULT_SETTINGS: Omit<SchedSettings, "assistant_id" | "updated_at"> = {
  min_notice_min: 120,
  booking_window_days: 30,
  cancel_window_min: 240,
  slot_step_min: 15,
  max_active_per_customer: 2,
  hold_ttl_min: 10,
  include_customer_name: 0,
  status: "draft",
};

export function getSettings(assistantId: string): SchedSettings {
  const row = db().prepare("SELECT * FROM sched_settings WHERE assistant_id = ?").get(assistantId) as SchedSettings | undefined;
  return row ?? { assistant_id: assistantId, updated_at: 0, ...DEFAULT_SETTINGS };
}

export function ensureSettings(assistantId: string): SchedSettings {
  db().prepare("INSERT OR IGNORE INTO sched_settings (assistant_id, updated_at) VALUES (?, ?)").run(assistantId, now());
  return getSettings(assistantId);
}

export type SchedulerConfig = {
  settings: SchedSettings;
  resources: SchedResource[];
  services: (SchedService & { resourceIds: string[]; aliasList: string[] })[];
  hours: HoursRule[];
  exceptions: ExceptionRule[];
};

export function loadConfig(assistantId: string): SchedulerConfig {
  const conn = db();
  const resources = conn.prepare("SELECT * FROM sched_resources WHERE assistant_id = ? AND active = 1 ORDER BY sort, created_at").all(assistantId) as SchedResource[];
  const activeIds = new Set(resources.map((r) => r.id));
  const links = conn
    .prepare("SELECT sr.service_id, sr.resource_id FROM sched_service_resources sr JOIN sched_services s ON s.id = sr.service_id WHERE s.assistant_id = ?")
    .all(assistantId) as { service_id: string; resource_id: string }[];
  const services = (conn.prepare("SELECT * FROM sched_services WHERE assistant_id = ? AND active = 1 ORDER BY sort, created_at").all(assistantId) as SchedService[]).map((s) => {
    const linked = links.filter((l) => l.service_id === s.id && activeIds.has(l.resource_id)).map((l) => l.resource_id);
    let aliasList: string[] = [];
    try {
      aliasList = (JSON.parse(s.aliases) as unknown[]).filter((x): x is string => typeof x === "string");
    } catch {
      /* bad JSON: no aliases */
    }
    // A service with no resources linked can be done by any resource.
    return { ...s, aliasList, resourceIds: linked.length ? linked : resources.map((r) => r.id) };
  });
  const hours = (conn.prepare("SELECT * FROM sched_hours WHERE assistant_id = ?").all(assistantId) as SchedHours[]).map((h) => ({
    resourceId: h.resource_id,
    weekday: h.weekday,
    open: h.open_min,
    close: h.close_min,
  }));
  const exceptions = (conn.prepare("SELECT * FROM sched_exceptions WHERE assistant_id = ?").all(assistantId) as SchedException[]).map((e) => ({
    resourceId: e.resource_id,
    from: e.date_from,
    to: e.date_to,
    open: e.open_min,
    close: e.close_min,
  }));
  return { settings: getSettings(assistantId), resources, services, hours, exceptions };
}

const norm = (s: string) => s.toLowerCase().normalize("NFKC").replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** The service a customer or the model named: id, name or alias, then a unique partial match. */
export function matchService<T extends { id: string; name: string; aliasList: string[] }>(services: T[], query: string): T | null {
  const q = norm(query);
  if (!q) return null;
  const exact = services.find((s) => s.id === query || norm(s.name) === q || s.aliasList.some((a) => norm(a) === q));
  if (exact) return exact;
  const partial = services.filter((s) => [s.name, ...s.aliasList].some((n) => norm(n).includes(q) || q.includes(norm(n))));
  return partial.length === 1 ? partial[0] : null;
}

/**
 * Phone numbers as digits with the country code (the WhatsApp wa_id format). Indian numbers without a
 * country code get 91. Returns null for anything that isn't a plausible number.
 */
export function normalizePhone(raw: string | null | undefined, defaultCountry = "91"): string | null {
  if (!raw) return null;
  let d = raw.replace(/\D/g, "");
  if (raw.trim().startsWith("00")) d = d.slice(2);
  else if (d.length === 11 && d.startsWith("0")) d = defaultCountry + d.slice(1);
  else if (d.length === 10) d = defaultCountry + d;
  return d.length >= 8 && d.length <= 15 ? d : null;
}

/** What customers see for a resource ("Dr Mehta"), or null when staff names are private. */
export const publicName = (r: SchedResource | undefined) => (r?.public_name?.trim() ? r.public_name.trim() : null);
