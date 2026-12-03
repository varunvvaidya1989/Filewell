import "server-only";
import { accessToken, ConnectionError, recordResult } from "@/lib/connections";
import { GOOGLE_HOSTS } from "@/lib/google";
import { fixedHostFetch, NetError, type NetResponse } from "@/lib/net";
import type { Interval } from "./availability";

/**
 * Google Calendar API calls for the scheduler. Every call goes through `call`, which adds the token,
 * retries once with a fresh token after a 401, and records the outcome on the connection (repeated
 * failures take the calendar's tools out of turns, §1 connection health).
 */

const API = "https://www.googleapis.com/calendar/v3";

export class CalendarError extends Error {
  constructor(
    public status: number,
    message: string,
    public retryable: boolean,
  ) {
    super(message);
    this.name = "CalendarError";
  }
}

type Ref = { assistantId: string; connectionId: string };

async function call(ref: Ref, method: string, path: string, body?: unknown, opts: { timeoutMs?: number; okStatuses?: number[] } = {}): Promise<NetResponse> {
  const send = async (token: string) =>
    fixedHostFetch(
      `${API}${path}`,
      { method, headers: { authorization: `Bearer ${token}`, ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined },
      GOOGLE_HOSTS,
      { timeoutMs: opts.timeoutMs ?? 8_000, maxBytes: 2_000_000 },
    );
  let res: NetResponse;
  try {
    res = await send(await accessToken(ref.assistantId, ref.connectionId));
    if (res.status === 401) res = await send(await accessToken(ref.assistantId, ref.connectionId, true));
  } catch (e) {
    if (e instanceof ConnectionError) throw new CalendarError(401, e.message, false);
    if (e instanceof NetError) {
      recordResult(ref.assistantId, ref.connectionId, false, e.message);
      throw new CalendarError(0, e.message, true);
    }
    throw e;
  }
  const ok = (res.status >= 200 && res.status < 300) || (opts.okStatuses || []).includes(res.status);
  if (ok) {
    recordResult(ref.assistantId, ref.connectionId, true);
    return res;
  }
  let message = `Google Calendar error ${res.status}`;
  try {
    message = res.json<{ error?: { message?: string } }>().error?.message || message;
  } catch {
    /* not JSON */
  }
  // 5xx and 429 are the calendar's problem; 4xx (other than those) are about the request.
  const retryable = res.status >= 500 || res.status === 429;
  if (retryable || res.status === 401 || res.status === 403) recordResult(ref.assistantId, ref.connectionId, false, message);
  throw new CalendarError(res.status, message.slice(0, 300), retryable);
}

export type CalendarListItem = { id: string; summary: string; primary: boolean; accessRole: string; timeZone?: string };

export async function listCalendars(ref: Ref): Promise<CalendarListItem[]> {
  const res = await call(ref, "GET", "/users/me/calendarList?maxResults=250&fields=items(id,summary,primary,accessRole,timeZone)");
  const items = res.json<{ items?: { id: string; summary?: string; primary?: boolean; accessRole: string; timeZone?: string }[] }>().items || [];
  return items.map((i) => ({ id: i.id, summary: i.summary || i.id, primary: Boolean(i.primary), accessRole: i.accessRole, timeZone: i.timeZone }));
}

/** Busy intervals per calendar. A calendar Google reports errors for throws (we can't promise a free slot). */
export async function freeBusy(ref: Ref, calendarIds: string[], from: number, to: number): Promise<Record<string, Interval[]>> {
  if (!calendarIds.length) return {};
  const res = await call(ref, "POST", "/freeBusy", { timeMin: new Date(from).toISOString(), timeMax: new Date(to).toISOString(), items: calendarIds.map((id) => ({ id })) });
  const cals = res.json<{ calendars?: Record<string, { busy?: { start: string; end: string }[]; errors?: { reason: string }[] }> }>().calendars || {};
  const out: Record<string, Interval[]> = {};
  for (const id of calendarIds) {
    const c = cals[id];
    if (!c || c.errors?.length) throw new CalendarError(502, `Calendar ${id} unavailable: ${c?.errors?.[0]?.reason || "missing"}`, true);
    out[id] = (c.busy || []).map((b) => ({ start: Date.parse(b.start), end: Date.parse(b.end) }));
  }
  return out;
}

export type EventBody = { summary: string; description: string; start: number; end: number; timeZone: string };

const eventJson = (id: string, e: EventBody) => ({
  id,
  summary: e.summary,
  description: e.description,
  start: { dateTime: new Date(e.start).toISOString(), timeZone: e.timeZone },
  end: { dateTime: new Date(e.end).toISOString(), timeZone: e.timeZone },
  // No attendees: Google would email them, and the customer's details stay in Filewell.
  reminders: { useDefault: true },
});

/**
 * Creates the event with a deterministic id, so a retry can't create a second one: if the id exists
 * (409), the event is updated to the same content instead.
 */
export async function upsertEvent(ref: Ref, calendarId: string, eventId: string, e: EventBody): Promise<void> {
  const cal = encodeURIComponent(calendarId);
  const res = await call(ref, "POST", `/calendars/${cal}/events?sendUpdates=none`, eventJson(eventId, e), { okStatuses: [409] });
  if (res.status === 409) await call(ref, "PUT", `/calendars/${cal}/events/${eventId}?sendUpdates=none`, { ...eventJson(eventId, e), status: "confirmed" });
}

/** Deletes an event; already gone (404/410) counts as done. */
export async function deleteEvent(ref: Ref, calendarId: string, eventId: string): Promise<void> {
  await call(ref, "DELETE", `/calendars/${encodeURIComponent(calendarId)}/events/${eventId}?sendUpdates=none`, undefined, { okStatuses: [404, 410] });
}

export type PastEvent = { calendarId: string; summary: string; start: number; end: number };

/**
 * Timed events in a range, for the setup draft. Only start, end and title are requested: never
 * descriptions or attendees (§8 Phase 2).
 */
export async function listEvents(ref: Ref, calendarId: string, from: number, to: number, maxEvents = 2000): Promise<PastEvent[]> {
  const out: PastEvent[] = [];
  let pageToken: string | undefined;
  for (let page = 0; page < 10 && out.length < maxEvents; page++) {
    const q = new URLSearchParams({
      timeMin: new Date(from).toISOString(),
      timeMax: new Date(to).toISOString(),
      singleEvents: "true",
      orderBy: "startTime",
      maxResults: "250",
      fields: "items(summary,start,end,status,transparency),nextPageToken",
      ...(pageToken ? { pageToken } : {}),
    });
    const res = await call(ref, "GET", `/calendars/${encodeURIComponent(calendarId)}/events?${q}`, undefined, { timeoutMs: 15_000 });
    const body = res.json<{
      items?: { summary?: string; start?: { dateTime?: string }; end?: { dateTime?: string }; status?: string; transparency?: string }[];
      nextPageToken?: string;
    }>();
    for (const i of body.items || []) {
      if (i.status === "cancelled" || i.transparency === "transparent" || !i.start?.dateTime || !i.end?.dateTime) continue;
      out.push({ calendarId, summary: (i.summary || "").slice(0, 120), start: Date.parse(i.start.dateTime), end: Date.parse(i.end.dateTime) });
    }
    pageToken = body.nextPageToken;
    if (!pageToken) break;
  }
  return out.slice(0, maxEvents);
}

/** Google event ids use base32hex (0-9, a-v). Derived from the booking id, so retries reuse it. */
export function eventIdFor(bookingId: string): string {
  const alphabet = "0123456789abcdefghijklmnopqrstuv";
  const bytes = Buffer.from(`filewell:${bookingId}`, "utf8");
  let bits = 0, value = 0, out = "";
  for (const b of bytes) {
    value = (value << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += alphabet[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += alphabet[(value << (5 - bits)) & 31];
  return out;
}
