/**
 * Free slots, computed in code (never by the model). Pure: no I/O, no clock, so it can be tested exhaustively.
 * docs/design/agentic-assistant.md §8 Phase 2.
 */
import { addDays, localParts, localToUtc, weekdayOf } from "./time";

export type Interval = { start: number; end: number };
/** Minutes after local midnight. */
export type MinuteRange = { open: number; close: number };

export type HoursRule = { resourceId: string | null; weekday: number; open: number; close: number };
/** A closure (open/close null) or one-off hours on local dates, for the business (resourceId null) or one resource. */
export type ExceptionRule = { resourceId: string | null; from: string; to: string; open: number | null; close: number | null };

export type AvailabilityInput = {
  tz: string;
  now: number;
  rules: { minNoticeMin: number; bookingWindowDays: number; slotStepMin: number };
  service: { durationMin: number; bufferBeforeMin: number; bufferAfterMin: number };
  /** Resources that can do the service. */
  resourceIds: string[];
  hours: HoursRule[];
  exceptions: ExceptionRule[];
  /** Busy time per resource: Google free/busy plus held and confirmed bookings (with their buffers). */
  busy: Record<string, Interval[]>;
  /** The customer's range (UTC ms). Clamped to the notice and the booking window. */
  from: number;
  to: number;
  /** At most this many slots (default 200). */
  limit?: number;
};

export type Slot = { start: number; end: number; resourceIds: string[] };

const overlaps = (a: Interval, b: Interval) => a.start < b.end && b.start < a.end;

function intersect(a: MinuteRange[], b: MinuteRange[]): MinuteRange[] {
  const out: MinuteRange[] = [];
  for (const x of a)
    for (const y of b) {
      const open = Math.max(x.open, y.open), close = Math.min(x.close, y.close);
      if (close > open) out.push({ open, close });
    }
  return out.sort((p, q) => p.open - q.open);
}

function exceptionFor(exceptions: ExceptionRule[], resourceId: string | null, date: string): ExceptionRule | undefined {
  // The latest-starting matching exception wins (a specific day inside a longer closure).
  return exceptions.filter((e) => e.resourceId === resourceId && e.from <= date && date <= e.to).sort((a, b) => (a.from < b.from ? 1 : -1))[0];
}

const fromException = (e: ExceptionRule): MinuteRange[] => (e.open == null || e.close == null || e.close <= e.open ? [] : [{ open: e.open, close: e.close }]);

/** Opening hours of one resource on one local date. Resource hours and exceptions narrow the business's. */
export function openHours(hours: HoursRule[], exceptions: ExceptionRule[], resourceId: string, date: string): MinuteRange[] {
  const weekday = weekdayOf(date);
  const toRange = (h: HoursRule) => ({ open: h.open, close: h.close });
  const bizException = exceptionFor(exceptions, null, date);
  const business = bizException ? fromException(bizException) : hours.filter((h) => h.resourceId === null && h.weekday === weekday).map(toRange);
  if (!business.length) return [];
  const resException = exceptionFor(exceptions, resourceId, date);
  if (resException) return intersect(business, fromException(resException));
  const own = hours.filter((h) => h.resourceId === resourceId);
  if (!own.length) return business;
  return intersect(business, own.filter((h) => h.weekday === weekday).map(toRange));
}

export function findSlots(input: AvailabilityInput): Slot[] {
  const { tz, now, rules, service } = input;
  const earliest = Math.max(input.from, now + rules.minNoticeMin * 60_000);
  const latest = Math.min(input.to, now + rules.bookingWindowDays * 86_400_000);
  if (latest < earliest || service.durationMin <= 0) return [];
  const step = Math.max(5, rules.slotStepMin);
  const limit = input.limit ?? 200;
  const byStart = new Map<number, Slot>();

  // One day either side so a UTC range covers every local date it touches.
  const firstDate = addDays(localParts(earliest, tz).date, -1);
  const lastDate = addDays(localParts(latest, tz).date, 1);
  for (let date = firstDate; date <= lastDate; date = addDays(date, 1)) {
    for (const resourceId of input.resourceIds) {
      const busy = input.busy[resourceId] || [];
      for (const range of openHours(input.hours, input.exceptions, resourceId, date)) {
        for (let m = range.open; m + service.durationMin <= range.close; m += step) {
          const start = localToUtc(date, m, tz);
          if (start < earliest || start > latest) continue;
          const end = start + service.durationMin * 60_000;
          const block = { start: start - service.bufferBeforeMin * 60_000, end: end + service.bufferAfterMin * 60_000 };
          if (busy.some((b) => overlaps(block, b))) continue;
          const slot = byStart.get(start);
          if (slot) slot.resourceIds.push(resourceId);
          else byStart.set(start, { start, end, resourceIds: [resourceId] });
        }
      }
    }
  }
  return [...byStart.values()].sort((a, b) => a.start - b.start).slice(0, limit);
}

/** Whether one exact start time is free on one resource (used again right before holding a slot). */
export function isFree(input: Omit<AvailabilityInput, "from" | "to" | "resourceIds">, resourceId: string, start: number): boolean {
  return findSlots({ ...input, resourceIds: [resourceId], from: start, to: start, limit: 1 }).some((s) => s.start === start);
}
