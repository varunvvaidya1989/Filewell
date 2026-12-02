import { describe, expect, it } from "vitest";
import { findSlots, isFree, openHours, type AvailabilityInput, type HoursRule } from "@/lib/agent/providers/scheduler/availability";
import { addDays, localParts, localToUtc, toLocalIso, weekdayOf } from "@/lib/agent/providers/scheduler/time";

const IST = "Asia/Kolkata";
// Monday 7 Dec 2026, 09:00 IST.
const MON = "2026-12-07";
const at = (date: string, hm: string, tz = IST) => {
  const [h, m] = hm.split(":").map(Number);
  return localToUtc(date, h * 60 + m, tz);
};
const times = (slots: { start: number }[], tz = IST) => slots.map((s) => toLocalIso(s.start, tz).slice(11, 16));

const weekdays = (open: string, close: string, resourceId: string | null = null): HoursRule[] =>
  [1, 2, 3, 4, 5, 6].map((weekday) => ({ resourceId, weekday, open: toMin(open), close: toMin(close) }));
function toMin(hm: string) {
  const [h, m] = hm.split(":").map(Number);
  return h * 60 + m;
}

function base(over: Partial<AvailabilityInput> = {}): AvailabilityInput {
  return {
    tz: IST,
    now: at(MON, "09:00"),
    rules: { minNoticeMin: 0, bookingWindowDays: 30, slotStepMin: 30 },
    service: { durationMin: 30, bufferBeforeMin: 0, bufferAfterMin: 0 },
    resourceIds: ["r1"],
    hours: weekdays("10:00", "13:00"),
    exceptions: [],
    busy: {},
    from: at(MON, "00:00"),
    to: at(MON, "23:59"),
    ...over,
  };
}

describe("time helpers", () => {
  it("converts IST local times to UTC and back", () => {
    expect(new Date(at(MON, "10:00")).toISOString()).toBe("2026-12-07T04:30:00.000Z");
    expect(localParts(at(MON, "10:00"), IST)).toMatchObject({ date: MON, weekday: 1, minutes: 600 });
    expect(toLocalIso(at(MON, "17:30"), IST)).toBe("2026-12-07T17:30:00+05:30");
  });

  it("handles local midnight, where the UTC date is the day before", () => {
    const t = at(MON, "00:15");
    expect(new Date(t).toISOString()).toBe("2026-12-06T18:45:00.000Z");
    expect(localParts(t, IST).date).toBe(MON);
  });

  it("handles a timezone with DST", () => {
    // New York: DST ends 1 Nov 2026 (EDT -4 → EST -5).
    expect(new Date(localToUtc("2026-10-31", 600, "America/New_York")).toISOString()).toBe("2026-10-31T14:00:00.000Z");
    expect(new Date(localToUtc("2026-11-02", 600, "America/New_York")).toISOString()).toBe("2026-11-02T15:00:00.000Z");
  });

  it("adds days and finds weekdays across month ends", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(weekdayOf("2026-12-06")).toBe(0);
  });
});

describe("findSlots", () => {
  it("lists slots inside opening hours, by the step", () => {
    expect(times(findSlots(base()))).toEqual(["10:00", "10:30", "11:00", "11:30", "12:00", "12:30"]);
  });

  it("only offers slots where the whole service fits before closing", () => {
    const slots = findSlots(base({ service: { durationMin: 60, bufferBeforeMin: 0, bufferAfterMin: 0 } }));
    expect(times(slots)).toEqual(["10:00", "10:30", "11:00", "11:30", "12:00"]);
  });

  it("respects the minimum notice", () => {
    const slots = findSlots(base({ now: at(MON, "10:10"), rules: { minNoticeMin: 60, bookingWindowDays: 30, slotStepMin: 30 } }));
    expect(times(slots)[0]).toBe("11:30");
  });

  it("never offers a time in the past", () => {
    expect(times(findSlots(base({ now: at(MON, "11:05") })))[0]).toBe("11:30");
  });

  it("respects the booking window", () => {
    const slots = findSlots(base({ rules: { minNoticeMin: 0, bookingWindowDays: 2, slotStepMin: 60 }, to: at(addDays(MON, 10), "23:00") }));
    const dates = new Set(slots.map((s) => localParts(s.start, IST).date));
    expect([...dates]).toEqual([MON, addDays(MON, 1)]);
    expect(Math.max(...slots.map((s) => s.start))).toBeLessThanOrEqual(at(MON, "09:00") + 2 * 86_400_000);
  });

  it("skips busy time, including the service's buffers", () => {
    const busy = { r1: [{ start: at(MON, "11:00"), end: at(MON, "11:30") }] };
    expect(times(findSlots(base({ busy })))).toEqual(["10:00", "10:30", "11:30", "12:00", "12:30"]);
    const buffered = findSlots(base({ busy, service: { durationMin: 30, bufferBeforeMin: 15, bufferAfterMin: 15 } }));
    expect(times(buffered)).toEqual(["10:00", "12:00", "12:30"]);
  });

  it("treats back-to-back appointments as free (half-open intervals)", () => {
    const busy = { r1: [{ start: at(MON, "10:00"), end: at(MON, "10:30") }] };
    expect(times(findSlots(base({ busy })))[0]).toBe("10:30");
  });

  it("is closed on days with no hours (Sunday)", () => {
    const sun = "2026-12-06";
    expect(findSlots(base({ now: at(sun, "08:00"), from: at(sun, "00:00"), to: at(sun, "23:59") }))).toEqual([]);
  });

  it("applies a business closure", () => {
    const exceptions = [{ resourceId: null, from: MON, to: MON, open: null, close: null }];
    expect(findSlots(base({ exceptions }))).toEqual([]);
  });

  it("applies one-off business hours", () => {
    const exceptions = [{ resourceId: null, from: MON, to: MON, open: toMin("11:00"), close: toMin("12:00") }];
    expect(times(findSlots(base({ exceptions })))).toEqual(["11:00", "11:30"]);
  });

  it("a day off for one resource leaves the others", () => {
    const exceptions = [{ resourceId: "r1", from: MON, to: addDays(MON, 3), open: null, close: null }];
    const slots = findSlots(base({ resourceIds: ["r1", "r2"], exceptions }));
    expect(slots.length).toBe(6);
    expect(slots.every((s) => s.resourceIds.join() === "r2")).toBe(true);
  });

  it("resource hours narrow business hours and don't widen them", () => {
    const hours = [...weekdays("10:00", "13:00"), ...weekdays("12:00", "18:00", "r1")];
    expect(times(findSlots(base({ hours })))).toEqual(["12:00", "12:30"]);
  });

  it("a resource with its own hours is off on weekdays it has none", () => {
    const hours: HoursRule[] = [...weekdays("10:00", "13:00"), { resourceId: "r1", weekday: 2, open: 600, close: 780 }];
    expect(findSlots(base({ hours }))).toEqual([]);
    expect(openHours(hours, [], "r1", addDays(MON, 1))).toEqual([{ open: 600, close: 780 }]);
  });

  it("merges resources that are free at the same time", () => {
    const busy = { r2: [{ start: at(MON, "10:00"), end: at(MON, "11:00") }] };
    const slots = findSlots(base({ resourceIds: ["r1", "r2"], busy }));
    expect(slots[0].resourceIds).toEqual(["r1"]);
    expect(slots.find((s) => times([s])[0] === "11:00")?.resourceIds).toEqual(["r1", "r2"]);
  });

  it("a service limited to some resources only uses those", () => {
    const busy = { r1: [{ start: at(MON, "00:00"), end: at(MON, "23:59") }] };
    expect(findSlots(base({ resourceIds: ["r1"], busy }))).toEqual([]);
    expect(findSlots(base({ resourceIds: ["r2"], busy })).length).toBe(6);
  });

  it("covers late-night hours that cross the UTC date line", () => {
    const hours: HoursRule[] = [{ resourceId: null, weekday: 1, open: toMin("00:00"), close: toMin("01:00") }, { resourceId: null, weekday: 1, open: toMin("23:00"), close: 1440 }];
    const slots = findSlots(base({ hours, now: at("2026-12-06", "20:00") }));
    expect(times(slots)).toEqual(["00:00", "00:30", "23:00", "23:30"]);
  });

  it("caps the number of slots", () => {
    expect(findSlots(base({ limit: 2 }))).toHaveLength(2);
  });

  it("returns nothing for an empty or inverted range", () => {
    expect(findSlots(base({ from: at(MON, "12:00"), to: at(MON, "11:00") }))).toEqual([]);
  });

  it("isFree checks one exact start", () => {
    const busy = { r1: [{ start: at(MON, "11:00"), end: at(MON, "11:30") }] };
    expect(isFree(base({ busy }), "r1", at(MON, "10:30"))).toBe(true);
    expect(isFree(base({ busy }), "r1", at(MON, "11:00"))).toBe(false);
    expect(isFree(base({ busy }), "r1", at(MON, "10:10"))).toBe(false); // not on the step grid
    expect(isFree(base({ busy }), "r1", at(MON, "13:00"))).toBe(false); // closed
  });
});
