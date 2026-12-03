/**
 * Google: stored sign-ins, token refresh, connection health, free/busy, and bookings copied to the
 * calendar (with retries). `fetch` is mocked; no network.
 */
import crypto from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db, type Assistant, type Booking, type Connection } from "@/lib/db";
import { accessToken, getConnection, readCredentials, saveGoogleConnection, setStatus } from "@/lib/connections";
import { schedulerProvider } from "@/lib/agent/providers/scheduler";
import { eventIdFor, listEvents } from "@/lib/agent/providers/scheduler/google-calendar";
import { runDue } from "@/lib/jobs/runner";
import { reconcile } from "@/lib/jobs/handlers";
import type { Prepared, ToolMeta, ToolSuccess } from "@/lib/agent/types";
import { seed } from "./helpers";
import { MON, at, setupScheduler, toolCtx, type Sched } from "./scheduler-helpers";

process.env.ENCRYPTION_KEYS = JSON.stringify({ k1: crypto.randomBytes(32).toString("base64") });
process.env.GOOGLE_CLIENT_ID = "cid";
process.env.GOOGLE_CLIENT_SECRET = "csecret";

type Call = { url: string; method: string; body: string; auth: string | null };
let calls: Call[] = [];
type Route = (c: Call) => Response | Promise<Response> | undefined;
let routes: Route[] = [];
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

beforeEach(() => {
  calls = [];
  routes = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit = {}) => {
    const c: Call = { url: String(url), method: init.method || "GET", body: String(init.body ?? ""), auth: new Headers(init.headers).get("authorization") };
    calls.push(c);
    for (const r of routes) {
      const res = await r(c);
      if (res) return res;
    }
    return json(404, { error: { message: `no route for ${c.method} ${c.url}` } });
  });
});
afterEach(() => vi.unstubAllGlobals());

const on = (method: string, path: string | RegExp, res: (c: Call) => Response) =>
  routes.push((c) => (c.method === method && (typeof path === "string" ? c.url.includes(path) : path.test(c.url)) ? res(c) : undefined));
const tokenCalls = () => calls.filter((c) => c.url.includes("oauth2.googleapis.com/token"));

let f: ReturnType<typeof seed>;
let con: Connection;
let s: Sched;
const PHONE = "919876543210";

function connect(expiresIn = 3600, email = "dr@clinic.in") {
  return saveGoogleConnection({ assistantId: f.assistantId, userId: f.owner.id, email, tokens: { access_token: "at1", refresh_token: "rt1", expires_in: expiresIn, scope: "calendar" } });
}

beforeEach(() => {
  f = seed();
  con = connect();
  s = setupScheduler(f.assistantId, { google: { connectionId: con.id, calendarId: "dr@clinic.in" } });
});

const assistant = () => db().prepare("SELECT * FROM assistants WHERE id = ?").get(f.assistantId) as Assistant;
const meta = (name: string) => schedulerProvider.listTools({ assistant: assistant(), channel: "whatsapp" }).find((t) => t.name === name) as ToolMeta;
const ctx = (o: Parameters<typeof toolCtx>[2] = {}) => toolCtx(f.assistantId, f.whatsappConv, { phone: PHONE, ...o });
const booking = () => db().prepare("SELECT * FROM bookings WHERE assistant_id = ? ORDER BY created_at, rowid").all(f.assistantId) as Booking[];
const status = () => getConnection(f.assistantId, con.id)!.status;
const alerts = () => db().prepare("SELECT kind, resolved_at FROM owner_alerts WHERE assistant_id = ?").all(f.assistantId) as { kind: string; resolved_at: number | null }[];
const freeBusyOk = (busy: { start: string; end: string }[] = []) => on("POST", "/freeBusy", () => json(200, { calendars: { "dr@clinic.in": { busy } } }));

describe("stored sign-ins", () => {
  it("encrypts tokens and binds them to their row", () => {
    const row = db().prepare("SELECT credentials_enc FROM connections WHERE id = ?").get(con.id) as { credentials_enc: string };
    expect(row.credentials_enc).toMatch(/^v2\.k1\./);
    expect(row.credentials_enc).not.toContain("rt1");
    expect(readCredentials(con)).toMatchObject({ access_token: "at1", refresh_token: "rt1" });
    // Copied into another assistant's connection, the token can't be read.
    const other = seed();
    const copy = saveGoogleConnection({ assistantId: other.assistantId, userId: other.owner.id, email: "x@y.in", tokens: { access_token: "a", refresh_token: "r", expires_in: 3600 } });
    db().prepare("UPDATE connections SET credentials_enc = ? WHERE id = ?").run(row.credentials_enc, copy.id);
    expect(readCredentials(getConnection(other.assistantId, copy.id)!)).toBeNull();
  });

  it("can't be read through another assistant", () => {
    const other = seed();
    expect(getConnection(other.assistantId, con.id)).toBeNull();
  });

  it("signing in again with the same account updates the same connection", () => {
    const again = saveGoogleConnection({ assistantId: f.assistantId, userId: f.owner.id, email: "dr@clinic.in", tokens: { access_token: "at2", refresh_token: "rt2", expires_in: 3600 } });
    expect(again.id).toBe(con.id);
    expect(readCredentials(again)?.refresh_token).toBe("rt2");
  });

  it("refuses a sign-in without offline access", () => {
    expect(() => saveGoogleConnection({ assistantId: f.assistantId, userId: null, email: "a@b.in", tokens: { access_token: "a", expires_in: 3600 } })).toThrow(/offline/);
  });
});

describe("token refresh", () => {
  it("uses the stored token until it's close to expiring", async () => {
    expect(await accessToken(f.assistantId, con.id)).toBe("at1");
    expect(tokenCalls()).toHaveLength(0);
  });

  it("refreshes once for concurrent callers, and saves a rotated refresh token", async () => {
    con = connect(30); // expires in 30 s
    on("POST", "oauth2.googleapis.com/token", () => json(200, { access_token: "at2", refresh_token: "rt2", expires_in: 3600 }));
    const [a, b] = await Promise.all([accessToken(f.assistantId, con.id), accessToken(f.assistantId, con.id)]);
    expect([a, b]).toEqual(["at2", "at2"]);
    expect(tokenCalls()).toHaveLength(1);
    expect(tokenCalls()[0].body).toContain("grant_type=refresh_token");
    expect(readCredentials(getConnection(f.assistantId, con.id)!)).toMatchObject({ access_token: "at2", refresh_token: "rt2" });
  });

  it("keeps the old refresh token when Google doesn't rotate it", async () => {
    con = connect(30);
    on("POST", "oauth2.googleapis.com/token", () => json(200, { access_token: "at2", expires_in: 3600 }));
    await accessToken(f.assistantId, con.id);
    expect(readCredentials(getConnection(f.assistantId, con.id)!)?.refresh_token).toBe("rt1");
  });

  it("invalid_grant: needs reconnect, the owner is alerted, and the calendar drops out of booking", async () => {
    con = connect(30);
    on("POST", "oauth2.googleapis.com/token", () => json(400, { error: "invalid_grant", error_description: "Token has been expired or revoked." }));
    await expect(accessToken(f.assistantId, con.id)).rejects.toMatchObject({ code: "needs_reconnect" });
    expect(status()).toBe("needs_reconnect");
    expect(alerts()).toContainEqual({ kind: "needs_reconnect", resolved_at: null });
    // Dr Mehta's calendar can't be read, so Haircut is offered on Chair 2 only, and nobody is named.
    const r = (await schedulerProvider.execute(meta("find_slots"), { service: "Haircut", date_from: MON }, ctx())) as ToolSuccess;
    expect(JSON.stringify(r.data)).not.toContain("Dr Mehta");
    expect(calls.filter((c) => c.url.includes("freeBusy"))).toHaveLength(0);
    // Reconnecting clears it.
    connect();
    expect(status()).toBe("connected");
    expect(alerts().every((a) => a.resolved_at)).toBe(true);
  });

  it("with every calendar down, booking tools go and the turn gets a fallback note", () => {
    db().prepare("DELETE FROM sched_service_resources").run();
    db().prepare("UPDATE sched_resources SET active = 0 WHERE id = ?").run(s.r2);
    setStatus(f.assistantId, con.id, "unreachable", "test");
    expect(schedulerProvider.listTools({ assistant: assistant(), channel: "whatsapp" })).toEqual([]);
    expect(schedulerProvider.notes!({ assistant: assistant(), channel: "whatsapp" })[0]).toMatch(/unavailable.*callback/);
  });
});

describe("calendar calls", () => {
  it("free/busy: asks for the mapped calendar and blocks busy times", async () => {
    freeBusyOk([{ start: "2026-12-07T05:30:00Z", end: "2026-12-07T06:30:00Z" }]); // 11:00–12:00 IST
    const r = (await schedulerProvider.execute(meta("find_slots"), { service: "Haircut", date_from: MON, staff: "Mehta", after: "10:00", before: "12:30" }, ctx())) as ToolSuccess;
    expect((r.data as { slots: { start: string }[] }).slots.map((x) => x.start.slice(11, 16))).toEqual(["10:00", "10:30", "12:00", "12:30"]);
    const fb = calls.find((c) => c.url.endsWith("/freeBusy"))!;
    expect(fb.auth).toBe("Bearer at1");
    expect(JSON.parse(fb.body)).toMatchObject({ items: [{ id: "dr@clinic.in" }], timeMin: expect.stringMatching(/^2026-12-0[67]T/) });
  });

  it("a 401 refreshes the token once and retries", async () => {
    // Google rejects the old token (revoked early), accepts the refreshed one.
    on("POST", "/freeBusy", (c) => (c.auth === "Bearer at1" ? json(401, { error: { message: "expired" } }) : json(200, { calendars: { "dr@clinic.in": { busy: [] } } })));
    on("POST", "oauth2.googleapis.com/token", () => json(200, { access_token: "at2", expires_in: 3600 }));
    const r = await schedulerProvider.execute(meta("find_slots"), { service: "Haircut", date_from: MON, staff: "Mehta" }, ctx());
    expect(r.ok).toBe(true);
    expect(tokenCalls()).toHaveLength(1);
    expect(calls.filter((c) => c.url.endsWith("/freeBusy")).map((c) => c.auth)).toEqual(["Bearer at1", "Bearer at2"]);
  });

  it("when Google can't answer, find_slots says so instead of guessing", async () => {
    on("POST", "/freeBusy", () => json(503, { error: { message: "backend" } }));
    const r = await schedulerProvider.execute(meta("find_slots"), { service: "Haircut", date_from: MON, staff: "Mehta" }, ctx());
    expect(r).toMatchObject({ ok: false, code: "unavailable", message: expect.stringContaining("callback") });
  });

  it("repeated failures mark the connection unreachable; a success brings it back", async () => {
    on("POST", "/freeBusy", () => json(500, {}));
    for (let i = 0; i < 3; i++) await schedulerProvider.execute(meta("find_slots"), { service: "Haircut", date_from: MON, staff: "Mehta" }, ctx());
    expect(status()).toBe("unreachable");
    expect(alerts()).toContainEqual({ kind: "connection_down", resolved_at: null });
    routes = [];
    on("GET", "/users/me/calendarList", () => json(200, { items: [{ id: "dr@clinic.in", accessRole: "owner" }] }));
    // The health check job probes it and restores it.
    reconcile(Date.now() - 120_000);
    await runDue("t", Date.now() + 60_000);
    expect(status()).toBe("connected");
    expect(alerts().every((a) => a.resolved_at)).toBe(true);
  });

  it("the setup draft reads only start, end and title of past events", async () => {
    on("GET", /\/events\?/, () => json(200, { items: [{ summary: "Haircut - Ravi", start: { dateTime: "2026-11-02T10:00:00+05:30" }, end: { dateTime: "2026-11-02T10:30:00+05:30" } }] }));
    const ev = await listEvents({ assistantId: f.assistantId, connectionId: con.id }, "dr@clinic.in", Date.now() - 1e9, Date.now());
    expect(ev).toEqual([{ calendarId: "dr@clinic.in", summary: "Haircut - Ravi", start: Date.parse("2026-11-02T10:00:00+05:30"), end: Date.parse("2026-11-02T10:30:00+05:30") }]);
    const url = decodeURIComponent(calls[0].url);
    expect(url).toContain("fields=items(summary,start,end,status,transparency),nextPageToken");
    expect(url).not.toMatch(/description|attendees/);
  });
});

describe("bookings copied to Google", () => {
  async function bookDrMehta(key = "cfm_1") {
    freeBusyOk();
    const p = (await schedulerProvider.prepare!(meta("book_appointment"), { service: "Haircut", start: "2026-12-07T11:00:00+05:30", name: "Asha" }, ctx())) as Prepared;
    return schedulerProvider.commit!(meta("book_appointment"), {}, p.state, ctx({ key }));
  }

  it("writes a minimal event with an id derived from the booking", async () => {
    on("POST", /\/calendars\/dr%40clinic\.in\/events\?/, () => json(200, { id: "x" }));
    const r = await bookDrMehta();
    expect(r).toMatchObject({ ok: true, data: { calendar: "added" } });
    const [b] = booking();
    expect(b).toMatchObject({ status: "confirmed", sync_status: "synced", ext_event_id: eventIdFor(b.id) });
    const ev = JSON.parse(calls.find((c) => c.method === "POST" && c.url.includes("/events"))!.body);
    expect(ev.id).toBe(eventIdFor(b.id));
    expect(ev.summary).toBe(`Haircut · Filewell ${b.reference}`);
    expect(JSON.stringify(ev)).not.toMatch(/Asha|98765|attendees/);
    expect(ev.start).toEqual({ dateTime: "2026-12-07T05:30:00.000Z", timeZone: "Asia/Kolkata" });
  });

  it("puts the name on the event only when the owner turned that on", async () => {
    db().prepare("UPDATE sched_settings SET include_customer_name = 1 WHERE assistant_id = ?").run(f.assistantId);
    on("POST", /\/events\?/, () => json(200, {}));
    await bookDrMehta();
    expect(JSON.parse(calls.find((c) => c.method === "POST" && c.url.includes("/events"))!.body).summary).toContain("Asha");
  });

  it("a failed write keeps the booking, marks it, and a retry with the same event id finishes it", async () => {
    on("POST", /\/events\?/, () => json(500, { error: { message: "backend" } }));
    const r = await bookDrMehta();
    expect(r).toMatchObject({ ok: true, data: { status: "confirmed", calendar: "will_retry" } });
    expect(booking()[0]).toMatchObject({ status: "confirmed", sync_status: "failed" });
    const job = db().prepare("SELECT * FROM jobs WHERE kind = 'sync_booking'").get() as { dedupe_key: string; status: string };
    expect(job).toMatchObject({ dedupe_key: `sync:${booking()[0].id}`, status: "queued" });

    // The first attempt actually reached Google: the retry sees 409 and updates the same event.
    routes = [];
    on("POST", /\/events\?/, () => json(409, { error: { message: "The requested identifier already exists." } }));
    on("PUT", /\/events\/[0-9a-v]+\?/, () => json(200, {}));
    await runDue("t", Date.now() + 60_000);
    expect(booking()[0].sync_status).toBe("synced");
    const put = calls.find((c) => c.method === "PUT")!;
    expect(put.url).toContain(`/events/${eventIdFor(booking()[0].id)}`);
  });

  it("gives up after the retries and alerts the owner", async () => {
    on("POST", /\/events\?/, () => json(500, {}));
    await bookDrMehta();
    // Only this booking's retries (other tests' recurring jobs would fire again and again with the clock pushed ahead).
    db().prepare("UPDATE jobs SET status = 'cancelled' WHERE dedupe_key IS NOT ?").run(`sync:${booking()[0].id}`);
    for (let i = 0; i < 10; i++) await runDue("t", Date.now() + (i + 1) * 3_700_000);
    expect(db().prepare("SELECT status, attempts FROM jobs WHERE dedupe_key = ?").get(`sync:${booking()[0].id}`)).toEqual({ status: "failed", attempts: 8 });
    expect(alerts()).toContainEqual({ kind: "sync_failed", resolved_at: null });
  });

  it("cancelling deletes the event; an already-deleted event counts as done", async () => {
    on("POST", /\/events\?/, () => json(200, {}));
    on("DELETE", /\/events\//, () => json(410, {}));
    const r = (await bookDrMehta()) as ToolSuccess;
    const ref = (r.data as { reference: string }).reference;
    // The day before, well inside the 4-hour cancellation window.
    const dayBefore = { now: at("2026-12-06", "09:00") };
    const p = (await schedulerProvider.prepare!(meta("cancel_appointment"), { reference: ref }, ctx(dayBefore))) as Prepared;
    const c = await schedulerProvider.commit!(meta("cancel_appointment"), {}, p.state, ctx({ ...dayBefore, key: "cfm_2" }));
    expect(c.ok).toBe(true);
    expect(calls.some((x) => x.method === "DELETE" && x.url.includes(eventIdFor(booking()[0].id)))).toBe(true);
    expect(booking()[0]).toMatchObject({ status: "cancelled", sync_status: "synced" });
  });

  it("playground bookings never touch Google", async () => {
    freeBusyOk();
    const p = (await schedulerProvider.prepare!(meta("book_appointment"), { service: "Haircut", start: "2026-12-07T11:00:00+05:30", name: "Asha" }, ctx({ channel: "app" }))) as Prepared;
    await schedulerProvider.commit!(meta("book_appointment"), {}, p.state, ctx({ channel: "app", key: "cfm_t" }));
    expect(calls.some((c) => c.url.includes("/events"))).toBe(false);
    expect(booking()[0]).toMatchObject({ test: 1, sync_status: "not_applicable" });
  });
});

describe("event ids", () => {
  it("are valid Google ids (base32hex, 5–1024 chars) and stable", () => {
    const id = eventIdFor("bkg_abc123");
    expect(id).toMatch(/^[0-9a-v]{5,1024}$/);
    expect(eventIdFor("bkg_abc123")).toBe(id);
    expect(eventIdFor("bkg_abc124")).not.toBe(id);
  });
});

it("hold expiry job frees an abandoned hold", async () => {
  freeBusyOk();
  await schedulerProvider.prepare!(meta("book_appointment"), { service: "Haircut", start: "2026-12-07T11:00:00+05:30", name: "Asha" }, ctx({ now: Date.now() }));
  // Not yet due.
  await runDue("t", Date.now());
  expect(booking()[0].status).toBe("held");
  vi.useFakeTimers({ now: Date.now() + 11 * 60_000, toFake: ["Date"] });
  try {
    await runDue("t");
    expect(booking()[0].status).toBe("expired");
  } finally {
    vi.useRealTimers();
  }
});
