/**
 * Local-time helpers for the scheduler, using Intl only (no date library).
 * Local dates are 'YYYY-MM-DD' strings and times are minutes after local midnight.
 */

export type LocalParts = { date: string; weekday: number; minutes: number; y: number; m: number; d: number };

const fmtCache = new Map<string, Intl.DateTimeFormat>();
function fmt(tz: string) {
  let f = fmtCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      weekday: "short",
    });
    fmtCache.set(tz, f);
  }
  return f;
}

const WEEKDAYS: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

export function isValidTimeZone(tz: string): boolean {
  try {
    fmt(tz);
    return true;
  } catch {
    return false;
  }
}

/** The local date, weekday and minute of an instant in a timezone. */
export function localParts(ms: number, tz: string): LocalParts {
  const p = Object.fromEntries(fmt(tz).formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  const y = Number(p.year), m = Number(p.month), d = Number(p.day);
  return { y, m, d, date: `${p.year}-${p.month}-${p.day}`, weekday: WEEKDAYS[p.weekday], minutes: Number(p.hour) * 60 + Number(p.minute) };
}

/** Offset of the timezone from UTC at an instant, in ms (IST = +5:30 → 19_800_000). */
function offsetAt(ms: number, tz: string): number {
  const p = Object.fromEntries(fmt(tz).formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  const asUtc = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute), Number(p.second));
  return asUtc - Math.floor(ms / 1000) * 1000;
}

/** The instant of a local date and minute in a timezone. */
export function localToUtc(date: string, minutes: number, tz: string): number {
  const [y, m, d] = date.split("-").map(Number);
  const naive = Date.UTC(y, m - 1, d) + minutes * 60_000;
  let guess = naive - offsetAt(naive, tz);
  // A second pass settles instants next to a DST change.
  const second = naive - offsetAt(guess, tz);
  if (second !== guess) guess = second;
  return guess;
}

/** Adds whole days to a local date. */
export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

export function weekdayOf(date: string): number {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export const isLocalDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));

export const hhmm = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

/** "14:30" → 870, or null. */
export function parseHhmm(s: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(s.trim());
  if (!m) return null;
  const h = Number(m[1]), min = Number(m[2]);
  return h <= 24 && min < 60 && h * 60 + min <= 1440 ? h * 60 + min : null;
}

/** ISO 8601 with the local offset, e.g. 2026-12-05T17:00:00+05:30 (what the model reads and writes). */
export function toLocalIso(ms: number, tz: string): string {
  const p = localParts(ms, tz);
  const off = Math.round(offsetAt(ms, tz) / 60_000);
  const sign = off >= 0 ? "+" : "-";
  const a = Math.abs(off);
  return `${p.date}T${hhmm(p.minutes)}:00${sign}${hhmm(a)}`;
}

/** Customer-facing date and time, e.g. "Sat, 5 Dec, 5:00 pm". A bare language ("en", "hi") uses its Indian variant. */
export function formatLocal(ms: number, tz: string, locale = "en-IN"): string {
  try {
    return new Intl.DateTimeFormat(locale.includes("-") ? locale : `${locale}-IN`, { timeZone: tz, weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(new Date(ms));
  } catch {
    return new Date(ms).toISOString();
  }
}
