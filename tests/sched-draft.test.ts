import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import crypto from "node:crypto";
import { db, type SchedHours, type SchedResource, type SchedService, type SchedSettings } from "@/lib/db";
import { saveGoogleConnection } from "@/lib/connections";
import { applyDraft, buildDraft, extractFromEvents, startDraft, titleKey, type DraftCalendar, type DraftModelOutput } from "@/lib/agent/providers/scheduler/draft";
import { localToUtc } from "@/lib/agent/providers/scheduler/time";
import { runDue } from "@/lib/jobs/runner";
import { seed } from "./helpers";

process.env.ENCRYPTION_KEYS = JSON.stringify({ k1: crypto.randomBytes(32).toString("base64") });

const IST = "Asia/Kolkata";
const cal = (calendarId: string, name: string): DraftCalendar => ({ connectionId: "con_x", calendarId, name });
const dr = cal("dr@clinic.in", "Dr Mehta");
const hyg = cal("hyg@clinic.in", "Hygienist");

/** Events on weekdays in Nov 2026: Mon–Fri 10:00–18:00 at Dr Mehta, cleanings at the hygienist. */
function fixtureEvents() {
  const ev: { calendarId: string; summary: string; start: number; end: number }[] = [];
  for (let d = 2; d <= 27; d++) {
    const date = `2026-11-${String(d).padStart(2, "0")}`;
    const wd = new Date(`${date}T00:00:00Z`).getUTCDay();
    if (wd === 0 || wd === 6) continue;
    const add = (calendarId: string, summary: string, h: number, m: number, mins: number) => {
      const start = localToUtc(date, h * 60 + m, IST);
      ev.push({ calendarId, summary, start, end: start + mins * 60_000 });
    };
    add(dr.calendarId, `Root canal - Patient ${d}`, 10, 0, 60);
    add(dr.calendarId, "Consultation (new) 98765", 12, 0, 20);
    add(dr.calendarId, "Lunch", 13, 0, 60);
    add(dr.calendarId, `Consultation - Ravi`, 17, 30, 30);
    add(hyg.calendarId, "Cleaning | Asha", 11, 0, 45);
  }
  return ev;
}

describe("extraction in code", () => {
  it("normalises titles: separators, names and numbers go", () => {
    expect(titleKey("Haircut - Rahul")).toBe("haircut");
    expect(titleKey("Consultation (new) 98765")).toBe("consultation");
    expect(titleKey("Cleaning | Asha")).toBe("cleaning");
    expect(titleKey("Haircut · Filewell K7Q-4M2")).toBe("haircut");
  });

  it("finds recurring services with median length, and weekday hours", () => {
    const x = extractFromEvents(fixtureEvents(), [dr, hyg], IST);
    const byTitle = Object.fromEntries(x.services.map((s) => [s.title, s]));
    expect(byTitle["root canal"]).toMatchObject({ median_min: 60, calendars: ["Dr Mehta"] });
    expect(byTitle.consultation.median_min).toBe(25); // 20 and 30 min → 25
    expect(byTitle.cleaning.calendars).toEqual(["Hygienist"]);
    expect(byTitle.lunch).toBeDefined(); // the model is told to drop breaks
    expect(x.hours.map((h) => [h.weekday, h.open, h.close])).toEqual([1, 2, 3, 4, 5].map((wd) => [wd, "10:00", "18:00"]));
    expect(x.calendars).toEqual([{ name: "Dr Mehta", events: 80 }, { name: "Hygienist", events: 20 }]);
  });

  it("ignores one-offs", () => {
    const x = extractFromEvents([{ calendarId: dr.calendarId, summary: "Dentist conference", start: 0, end: 3_600_000 }], [dr], IST);
    expect(x.services).toEqual([]);
  });
});

describe("draft from the model's output", () => {
  const out: DraftModelOutput = {
    services: [
      { name: "Root canal", aliases: ["RCT", "root canal"], duration_min: 60, buffer_after_min: 10, price_text: "₹4,000", resources: ["Dr Mehta", "Unknown"], confidence: "high", evidence: "KB price list", conflict: null },
      { name: "Consultation", aliases: [], duration_min: 20, buffer_after_min: 0, price_text: null, resources: [], confidence: "medium", evidence: "calendar median 25", conflict: null },
      { name: "Cleaning", aliases: [], duration_min: 30, buffer_after_min: 0, price_text: null, resources: ["Hygienist"], confidence: "high", evidence: "playbook", conflict: "Playbook says 30 min; calendar shows 45" },
    ],
    hours: [
      { weekday: 1, open: "10:00", close: "18:00", confidence: "high", evidence: "playbook", conflict: null },
      { weekday: 6, open: "10:00", close: "14:00", confidence: "high", evidence: "playbook", conflict: null },
      { weekday: 2, open: "09:00", close: "20:00", confidence: "high", evidence: "playbook", conflict: null },
      { weekday: 3, open: "18:00", close: "10:00", confidence: "high", evidence: "bad", conflict: null },
    ],
    settings: { min_notice_min: 120, cancel_window_min: 240, booking_window_days: 30, slot_step_min: 15, confidence: "low", evidence: "defaults" },
  };

  it("marks unsure and conflicting items 'please check', and confident ones not", () => {
    const x = extractFromEvents(fixtureEvents(), [dr, hyg], IST);
    const d = buildDraft([dr, hyg], x, out);
    const svc = Object.fromEntries(d.services.map((s) => [s.name, s]));
    expect(svc["Root canal"]).toMatchObject({ review_note: null, aliases: ["RCT"], resources: ["Dr Mehta"] });
    expect(svc.Consultation.review_note).toMatch(/^Please check \(medium confidence\)/);
    expect(svc.Cleaning.review_note).toBe("Please check: Playbook says 30 min; calendar shows 45");
    expect(d.settings.review_note).toMatch(/low confidence/);
  });

  it("flags hours that disagree with the calendar, and drops impossible ones", () => {
    const x = extractFromEvents(fixtureEvents(), [dr, hyg], IST);
    const d = buildDraft([dr, hyg], x, out);
    expect(d.hours.map((h) => h.weekday)).toEqual([1, 6, 2]);
    expect(d.hours.find((h) => h.weekday === 1)!.review_note).toBeNull();
    expect(d.hours.find((h) => h.weekday === 2)!.review_note).toBe("Please check: the calendar suggests 10:00–18:00.");
  });

  it("without a model, everything comes from the calendar and is marked for checking", () => {
    const d = buildDraft([dr], extractFromEvents(fixtureEvents(), [dr], IST), null);
    expect(d.services.every((s) => s.review_note?.startsWith("Please check"))).toBe(true);
    expect(d.services.find((s) => s.name === "Root canal")).toMatchObject({ duration_min: 60 });
    expect(d.resources).toEqual([{ name: "Dr Mehta", calendar: dr, review_note: "Choose whether customers see this name." }]);
  });
});

describe("drafting and applying", () => {
  let f: ReturnType<typeof seed>;
  beforeEach(() => {
    f = seed();
    vi.stubGlobal("fetch", async (url: string) => {
      const u = String(url);
      const calId = decodeURIComponent(/\/calendars\/([^/]+)\/events/.exec(u)?.[1] || "");
      const items = fixtureEvents()
        .filter((e) => e.calendarId === calId)
        .map((e) => ({ summary: e.summary, start: { dateTime: new Date(e.start).toISOString() }, end: { dateTime: new Date(e.end).toISOString() } }));
      return new Response(JSON.stringify({ items }), { status: 200 });
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("runs as a job, stores a draft, and applying it creates the setup and turns booking on", async () => {
    const con = saveGoogleConnection({ assistantId: f.assistantId, userId: f.owner.id, email: "dr@clinic.in", tokens: { access_token: "a", refresh_token: "r", expires_in: 3600 } });
    const cals = [{ ...dr, connectionId: con.id }, { ...hyg, connectionId: con.id }];
    const id = startDraft(f.assistantId, cals);
    await runDue("t");
    const row = db().prepare("SELECT * FROM sched_drafts WHERE id = ?").get(id) as { status: string; draft_json: string; evidence_summary: string };
    expect(row.status).toBe("ready");
    expect(row.evidence_summary).toBe("8 weeks, 100 events, 2 calendars");
    const draft = JSON.parse(row.draft_json);
    expect(draft.services.map((s: { name: string }) => s.name)).toEqual(expect.arrayContaining(["Root canal", "Consultation", "Cleaning"]));
    expect(db().prepare("SELECT status FROM sched_settings WHERE assistant_id = ?").get(f.assistantId)).toBeUndefined(); // nothing active yet

    // The owner drops "Lunch" before applying.
    draft.services = draft.services.filter((s: { name: string }) => s.name !== "Lunch");
    applyDraft(f.assistantId, id, draft);
    const settings = db().prepare("SELECT * FROM sched_settings WHERE assistant_id = ?").get(f.assistantId) as SchedSettings;
    expect(settings.status).toBe("active");
    const resources = db().prepare("SELECT * FROM sched_resources WHERE assistant_id = ? ORDER BY sort").all(f.assistantId) as SchedResource[];
    expect(resources.map((r) => [r.name, r.calendar_source, r.calendar_id, r.public_name])).toEqual([
      ["Dr Mehta", "google", "dr@clinic.in", null],
      ["Hygienist", "google", "hyg@clinic.in", null],
    ]);
    const services = db().prepare("SELECT * FROM sched_services WHERE assistant_id = ? AND active = 1").all(f.assistantId) as SchedService[];
    expect(services.map((s) => s.name).sort()).toEqual(["Cleaning", "Consultation", "Root canal"]);
    const cleaning = services.find((s) => s.name === "Cleaning")!;
    const links = db().prepare("SELECT resource_id FROM sched_service_resources WHERE service_id = ?").all(cleaning.id) as { resource_id: string }[];
    expect(links.map((l) => l.resource_id)).toEqual([resources[1].id]);
    expect((db().prepare("SELECT * FROM sched_hours WHERE assistant_id = ?").all(f.assistantId) as SchedHours[]).map((h) => h.weekday)).toEqual([1, 2, 3, 4, 5]);
    // Applying twice isn't possible; a new draft updates rows in place (bookings keep pointing at them).
    expect(() => applyDraft(f.assistantId, id, draft)).toThrow();
    const id2 = startDraft(f.assistantId, cals);
    await runDue("t");
    applyDraft(f.assistantId, id2, JSON.parse((db().prepare("SELECT draft_json FROM sched_drafts WHERE id = ?").get(id2) as { draft_json: string }).draft_json));
    expect((db().prepare("SELECT COUNT(*) AS c FROM sched_resources WHERE assistant_id = ?").get(f.assistantId) as { c: number }).c).toBe(2);
  });

  it("a newer draft discards the earlier one", () => {
    const a = startDraft(f.assistantId, []);
    startDraft(f.assistantId, []);
    expect(db().prepare("SELECT status FROM sched_drafts WHERE id = ?").get(a)).toEqual({ status: "discarded" });
  });
});
