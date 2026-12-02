/**
 * The scheduler provider and its booking rules, called directly (the policy layer around it is
 * covered by agent-policy and agent-confirm tests). Calendars are Filewell's own here; Google is in
 * scheduler-google.test.ts.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { db, type Assistant, type Booking } from "@/lib/db";
import { schedulerProvider } from "@/lib/agent/providers/scheduler";
import { expireHolds } from "@/lib/agent/providers/scheduler/bookings";
import { matchService, normalizePhone } from "@/lib/agent/providers/scheduler/store";
import type { Prepared, ToolFailure, ToolMeta, ToolSuccess } from "@/lib/agent/types";
import { seed } from "./helpers";
import { MON, at, setupScheduler, toolCtx, type Sched } from "./scheduler-helpers";

const PHONE = "919876543210";
const OTHER = "919811112222";

let f: ReturnType<typeof seed>;
let s: Sched;

beforeEach(() => {
  f = seed();
  s = setupScheduler(f.assistantId);
});

const assistant = () => db().prepare("SELECT * FROM assistants WHERE id = ?").get(f.assistantId) as Assistant;
const meta = (name: string): ToolMeta => {
  const m = schedulerProvider.listTools({ assistant: assistant(), channel: "whatsapp" }).find((t) => t.name === name) ?? schedulerProvider.listTools({ assistant: assistant(), channel: "widget" }).find((t) => t.name === name);
  if (!m) throw new Error(`no tool ${name}`);
  return m;
};
const ctx = (o: Parameters<typeof toolCtx>[2] = {}) => toolCtx(f.assistantId, f.whatsappConv, { phone: PHONE, ...o });
const bookings = () => db().prepare("SELECT * FROM bookings WHERE assistant_id = ? ORDER BY created_at, rowid").all(f.assistantId) as Booking[];

async function findSlots(input: Record<string, unknown>, o: Parameters<typeof toolCtx>[2] = {}) {
  const r = await schedulerProvider.execute(meta("find_slots"), input, ctx(o));
  return r as ToolSuccess & { data: { slots: { start: string; label: string; with?: string[] }[]; alternatives?: { start: string }[]; more_available?: boolean } };
}
const prepare = (name: string, input: Record<string, unknown>, o: Parameters<typeof toolCtx>[2] = {}) => schedulerProvider.prepare!(meta(name), input, ctx(o));
const commit = (name: string, prepared: Prepared, key: string, o: Parameters<typeof toolCtx>[2] = {}) =>
  schedulerProvider.commit!(meta(name), {}, prepared.state, ctx({ ...o, key }));

async function book(start = "2026-12-07T11:00:00+05:30", o: Parameters<typeof toolCtx>[2] = {}, service = "Haircut") {
  const p = (await prepare("book_appointment", { service, start, name: "Asha" }, o)) as Prepared;
  if ("ok" in p) throw new Error(JSON.stringify(p));
  const r = await commit("book_appointment", p, `cfm_${Math.random().toString(36).slice(2)}`, o);
  if (!r.ok) throw new Error(JSON.stringify(r));
  return r.data as { reference: string; start: string };
}

describe("tools offered", () => {
  it("offers the scheduler tools only when the scheduler is active", () => {
    expect(schedulerProvider.listTools({ assistant: assistant(), channel: "whatsapp" }).map((t) => t.name)).toEqual([
      "find_slots",
      "book_appointment",
      "reschedule_appointment",
      "cancel_appointment",
      "find_my_bookings",
      "verify_booking",
    ]);
    db().prepare("UPDATE sched_settings SET status = 'draft' WHERE assistant_id = ?").run(f.assistantId);
    expect(schedulerProvider.listTools({ assistant: assistant(), channel: "whatsapp" })).toEqual([]);
  });

  it("writes are high risk and need confirmation; reads don't", () => {
    for (const n of ["book_appointment", "reschedule_appointment", "cancel_appointment"]) expect(meta(n)).toMatchObject({ kind: "write", risk: "high", confirm: true });
    expect(meta("find_slots")).toMatchObject({ kind: "read", confirm: false });
    expect(meta("find_my_bookings").needsIdentity).toBe("customer");
  });

  it("lists the services in the find_slots description", () => {
    expect(meta("find_slots").description).toContain("Haircut (30 min, ₹300)");
    expect(meta("find_slots").description).toContain("Colour (60 min)");
  });
});

describe("find_slots", () => {
  it("returns free times in the business's timezone, with labels", async () => {
    const r = await findSlots({ service: "Haircut", date_from: MON });
    expect(r.ok).toBe(true);
    // Notice is 60 min from 09:00, so the first slot is 10:00.
    expect(r.data.slots[0]).toMatchObject({ start: "2026-12-07T10:00:00+05:30", label: expect.stringMatching(/Mon.*7 Dec.*10:00/i) });
    expect(r.data.more_available).toBe(true);
    expect(r.data.slots).toHaveLength(12);
    // So the model doesn't read "not listed" as "taken".
    expect((r.data as { note?: string }).note).toMatch(/missing from this list may still be free/);
  });

  it("narrows to a time window ('evening')", async () => {
    const r = await findSlots({ service: "Haircut", date_from: MON, after: "16:00", before: "17:00" });
    expect(r.data.slots.map((x) => x.start.slice(11, 16))).toEqual(["16:00", "16:30", "17:00"]);
  });

  it("matches aliases (Hinglish names)", async () => {
    expect((await findSlots({ service: "baal katwana", date_from: MON })).ok).toBe(true);
    const cfgServices = [{ id: "a", name: "Haircut", aliasList: ["hair cut"] }, { id: "b", name: "Hair colour", aliasList: [] }];
    expect(matchService(cfgServices, "HAIRCUT")?.id).toBe("a");
    expect(matchService(cfgServices, "hair")).toBeNull(); // ambiguous
  });

  it("an unknown service lists the real ones", async () => {
    const r = (await schedulerProvider.execute(meta("find_slots"), { service: "Massage", date_from: MON }, ctx())) as ToolFailure;
    expect(r).toMatchObject({ ok: false, code: "not_found" });
    expect(r.message).toContain("Haircut, Colour");
  });

  it("on a closed day, offers the next free times instead", async () => {
    const r = await findSlots({ service: "Haircut", date_from: "2026-12-06" }, { now: at("2026-12-05", "20:00") });
    expect(r.data.slots).toEqual([]);
    expect(r.data.alternatives![0].start).toBe("2026-12-07T10:00:00+05:30");
    // The alternatives are evidence for the output check, or offering them would be blocked.
    expect(r.text).toMatch(/^Haircut \(30 min, ₹300\)\. Nothing free for Haircut in the asked dates\. Next free times: Mon.*7 Dec.*10:00/i);
  });

  it("when the asked hours are full, the other times that day are in the evidence", async () => {
    const r = await findSlots({ service: "Haircut", date_from: MON, after: "08:00", before: "09:00" });
    expect(r.data.slots).toEqual([]);
    expect(r.text).toContain("Nothing free for Haircut in the asked hours");
    expect(r.text).toMatch(/Other free times that day: Mon, 7 Dec, 10:00 am \(Dr Mehta\)/);
  });

  it("the evidence has the service's length and price, and the staff names", async () => {
    const r = await findSlots({ service: "Haircut", date_from: MON, after: "10:00", before: "10:00" });
    expect(r.text).toMatch(/^Haircut \(30 min, ₹300\)\. Free times for Haircut: .*10:00.* \(Dr Mehta\)$/);
    expect(r.data).toMatchObject({ duration_min: 30, price: "₹300" });
  });

  it("names only resources that have a public name", async () => {
    const r = await findSlots({ service: "Haircut", date_from: MON, after: "10:00", before: "10:00" });
    expect(r.data.slots[0].with).toEqual(["Dr Mehta"]);
    const colour = await findSlots({ service: "Colour", date_from: MON, after: "10:00", before: "10:00" });
    expect(colour.data.slots[0].with).toBeUndefined();
  });

  it("filters by a staff member the customer asked for", async () => {
    const r = await findSlots({ service: "Colour", date_from: MON, staff: "Mehta" });
    expect(r.ok).toBe(false); // Dr Mehta doesn't do colour
    expect((await findSlots({ service: "Haircut", date_from: MON, staff: "mehta" })).ok).toBe(true);
  });

  it("never searches more than 14 days", async () => {
    const r = await findSlots({ service: "Haircut", date_from: MON, date_to: "2027-03-01" });
    const last = r.data.slots.at(-1)!.start.slice(0, 10);
    expect(last <= "2026-12-21").toBe(true);
  });

  it("rejects bad dates and times", async () => {
    expect((await schedulerProvider.execute(meta("find_slots"), { service: "Haircut", date_from: "7/12/2026" }, ctx())).ok).toBe(false);
    expect((await schedulerProvider.execute(meta("find_slots"), { service: "Haircut", date_from: MON, after: "5pm" }, ctx())).ok).toBe(false);
  });
});

describe("book", () => {
  it("prepare holds the slot and writes the card from the stored input", async () => {
    const p = (await prepare("book_appointment", { service: "Haircut", start: "2026-12-07T11:00:00+05:30", name: "Asha" })) as Prepared;
    expect(p.card?.title).toBe("Book Haircut");
    expect(p.card?.fields).toEqual([
      { label: "Service", value: "Haircut" },
      { label: "When", value: expect.stringMatching(/7 Dec.*11:00/) },
      { label: "With", value: "Dr Mehta" },
      { label: "Name", value: "Asha" },
      { label: "Phone", value: expect.stringMatching(/^\+91 .*10$/) },
    ]);
    expect(p.card?.note).toContain("4 hours");
    const [b] = bookings();
    expect(b).toMatchObject({ status: "held", customer_phone: PHONE, resource_id: s.r1 });
    expect(p.expiresAt).toBe(b.hold_expires_at);
  });

  it("the verified phone wins over one the model passes", async () => {
    await prepare("book_appointment", { service: "Haircut", start: "2026-12-07T11:00:00+05:30", name: "Asha", phone: OTHER });
    expect(bookings()[0].customer_phone).toBe(PHONE);
  });

  it("on the web, needs a phone number and normalises it", async () => {
    const web = { phone: null, channel: "widget" as const };
    const none = (await prepare("book_appointment", { service: "Haircut", start: "2026-12-07T11:00:00+05:30", name: "Asha" }, web)) as ToolFailure;
    expect(none).toMatchObject({ ok: false, code: "invalid_input" });
    await prepare("book_appointment", { service: "Haircut", start: "2026-12-07T11:00:00+05:30", name: "Asha", phone: "098765 43210" }, web);
    expect(bookings()[0].customer_phone).toBe(PHONE);
  });

  it("refuses a time find_slots wouldn't offer", async () => {
    for (const start of ["2026-12-07T11:10:00+05:30", "2026-12-07T09:30:00+05:30", "2026-12-06T11:00:00+05:30", "2026-12-07T17:45:00+05:30"]) {
      const r = (await prepare("book_appointment", { service: "Haircut", start, name: "Asha" })) as ToolFailure;
      expect(r, start).toMatchObject({ ok: false, code: "conflict" });
    }
    expect(bookings()).toHaveLength(0);
  });

  it("reads a start time without an offset in the business's timezone", async () => {
    await prepare("book_appointment", { service: "Haircut", start: "2026-12-07T11:00", name: "Asha" });
    expect(bookings()[0].start_at).toBe(at(MON, "11:00"));
  });

  it("two customers proposing the same last slot: the second gets a conflict", async () => {
    // Colour can only be done on r2, so the slot exists once.
    const first = await prepare("book_appointment", { service: "Colour", start: "2026-12-07T15:00:00+05:30", name: "Asha" });
    expect("ok" in first).toBe(false);
    const second = (await prepare("book_appointment", { service: "Colour", start: "2026-12-07T15:00:00+05:30", name: "Ravi" }, { phone: OTHER })) as ToolFailure;
    expect(second).toMatchObject({ ok: false, code: "conflict" });
  });

  it("a slot two resources can do goes to the second resource for the second customer", async () => {
    await prepare("book_appointment", { service: "Haircut", start: "2026-12-07T11:00:00+05:30", name: "Asha" });
    await prepare("book_appointment", { service: "Haircut", start: "2026-12-07T11:00:00+05:30", name: "Ravi" }, { phone: OTHER });
    expect(bookings().map((b) => b.resource_id)).toEqual([s.r1, s.r2]);
    const third = (await prepare("book_appointment", { service: "Haircut", start: "2026-12-07T11:00:00+05:30", name: "Sam" }, { phone: "919800000000" })) as ToolFailure;
    expect(third.code).toBe("conflict");
  });

  it("buffers block the time after a booking", async () => {
    await book("2026-12-07T15:00:00+05:30", {}, "Colour"); // 15:00–16:00 + 15 min buffer
    const r = await findSlots({ service: "Colour", date_from: MON, after: "15:00", before: "17:00" });
    expect(r.data.slots.map((x) => x.start.slice(11, 16))).toEqual(["16:30", "17:00"]);
  });

  it("commit confirms the hold, and is idempotent on the confirmation id", async () => {
    const p = (await prepare("book_appointment", { service: "Haircut", start: "2026-12-07T11:00:00+05:30", name: "Asha" })) as Prepared;
    const a = await commit("book_appointment", p, "cfm_same");
    const b = await commit("book_appointment", p, "cfm_same");
    expect(a.ok && b.ok).toBe(true);
    expect((a as ToolSuccess).data).toEqual((b as ToolSuccess).data);
    const rows = bookings();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: "confirmed", idempotency_key: "cfm_same", sync_status: "not_applicable", hold_expires_at: null });
    expect(rows[0].reference).toMatch(/^[A-HJ-NP-Z2-9]{3}-[A-HJ-NP-Z2-9]{3}$/);
    expect((a as ToolSuccess).text).toContain(rows[0].reference);
  });

  it("release frees the slot", async () => {
    const p = (await prepare("book_appointment", { service: "Colour", start: "2026-12-07T15:00:00+05:30", name: "Asha" })) as Prepared;
    await schedulerProvider.release!(meta("book_appointment"), p.state, ctx());
    expect(bookings()[0].status).toBe("expired");
    expect("ok" in (await prepare("book_appointment", { service: "Colour", start: "2026-12-07T15:00:00+05:30", name: "Ravi" }, { phone: OTHER }))).toBe(false);
  });

  it("an expired hold is still confirmed if nobody took the time", async () => {
    const p = (await prepare("book_appointment", { service: "Colour", start: "2026-12-07T15:00:00+05:30", name: "Asha" })) as Prepared;
    expireHolds(at(MON, "09:30"));
    const r = await commit("book_appointment", p, "cfm_late", { now: at(MON, "09:30") });
    expect(r.ok).toBe(true);
  });

  it("an expired hold whose time was taken fails with a conflict", async () => {
    const p = (await prepare("book_appointment", { service: "Colour", start: "2026-12-07T15:00:00+05:30", name: "Asha" })) as Prepared;
    expireHolds(at(MON, "09:30"));
    await book("2026-12-07T15:00:00+05:30", { phone: OTHER, now: at(MON, "09:31") }, "Colour");
    const r = await commit("book_appointment", p, "cfm_late", { now: at(MON, "09:32") });
    expect(r).toMatchObject({ ok: false, code: "conflict" });
  });

  it("limits upcoming bookings per customer", async () => {
    await book("2026-12-07T11:00:00+05:30");
    await book("2026-12-07T12:00:00+05:30");
    const r = (await prepare("book_appointment", { service: "Haircut", start: "2026-12-07T13:00:00+05:30", name: "Asha" })) as ToolFailure;
    expect(r).toMatchObject({ ok: false, code: "outside_rules" });
  });

  it("playground bookings are marked as tests and never block real customers", async () => {
    await book("2026-12-07T15:00:00+05:30", { channel: "app", phone: PHONE }, "Colour");
    expect(bookings()[0]).toMatchObject({ test: 1, status: "confirmed", sync_status: "not_applicable" });
    const real = await findSlots({ service: "Colour", date_from: MON, after: "15:00", before: "15:00" });
    expect(real.data.slots).toHaveLength(1);
    const playground = await findSlots({ service: "Colour", date_from: MON, after: "15:00", before: "15:00" }, { channel: "app" });
    expect(playground.data.slots).toHaveLength(0);
  });
});

describe("customer's own bookings", () => {
  it("find_my_bookings returns only the verified customer's bookings", async () => {
    const mine = await book("2026-12-07T11:00:00+05:30");
    await book("2026-12-07T12:00:00+05:30", { phone: OTHER });
    const r = (await schedulerProvider.execute(meta("find_my_bookings"), {}, ctx())) as ToolSuccess;
    expect((r.data as { bookings: { reference: string }[] }).bookings.map((b) => b.reference)).toEqual([mine.reference]);
  });

  it("cancel: someone else's reference looks like a missing one", async () => {
    const theirs = await book("2026-12-07T12:00:00+05:30", { phone: OTHER });
    const r = (await prepare("cancel_appointment", { reference: theirs.reference })) as ToolFailure;
    expect(r).toMatchObject({ ok: false, code: "not_found" });
    expect(r.message).not.toContain("phone");
  });

  it("cancel inside the window: card, then commit cancels", async () => {
    const mine = await book("2026-12-07T15:00:00+05:30");
    const p = (await prepare("cancel_appointment", { reference: mine.reference.toLowerCase().replace("-", "") })) as Prepared;
    expect(p.card?.title).toBe(`Cancel booking ${mine.reference}`);
    const r = await commit("cancel_appointment", p, "cfm_c1");
    expect(r).toMatchObject({ ok: true, data: { status: "cancelled", reference: mine.reference } });
    expect(bookings()[0].status).toBe("cancelled");
    // Cancelling again is harmless.
    expect((await commit("cancel_appointment", p, "cfm_c1")).ok).toBe(true);
  });

  it("cancel outside the window is refused", async () => {
    const mine = await book("2026-12-07T12:00:00+05:30");
    const r = (await prepare("cancel_appointment", { reference: mine.reference }, { now: at(MON, "09:30") })) as ToolFailure;
    expect(r).toMatchObject({ ok: false, code: "outside_rules" });
    expect(r.message).toContain("4 hours");
  });

  it("reschedule keeps the reference, cancels the old time and links them", async () => {
    const mine = await book("2026-12-07T15:00:00+05:30");
    const p = (await prepare("reschedule_appointment", { reference: mine.reference, new_start: "2026-12-08T11:00:00+05:30" })) as Prepared;
    expect(p.card?.fields?.map((x) => x.label)).toEqual(["Service", "From", "To"]);
    const r = await commit("reschedule_appointment", p, "cfm_r1");
    expect(r).toMatchObject({ ok: true, data: { reference: mine.reference, start: "2026-12-08T11:00:00+05:30" } });
    const [old, moved] = bookings();
    expect(old).toMatchObject({ status: "cancelled" });
    expect(old.reference).not.toBe(mine.reference);
    expect(moved).toMatchObject({ status: "confirmed", reference: mine.reference, rescheduled_from: old.id, resource_id: old.resource_id });
  });

  it("reschedule to an overlapping time on the same resource works (its own time doesn't block it)", async () => {
    const mine = await book("2026-12-07T15:00:00+05:30", {}, "Colour");
    const p = await prepare("reschedule_appointment", { reference: mine.reference, new_start: "2026-12-07T15:30:00+05:30" });
    expect("ok" in p).toBe(false);
  });

  it("verify_booking: the right reference and phone verify the web visitor", async () => {
    const mine = await book("2026-12-07T15:00:00+05:30");
    const web = (o: Parameters<typeof toolCtx>[2] = {}) => toolCtx(f.assistantId, f.widgetConv, { channel: "widget", ...o });
    const wrong = await schedulerProvider.execute(meta("verify_booking"), { reference: mine.reference, phone: "9811112222" }, web());
    expect(wrong).toMatchObject({ ok: false, code: "not_found" });
    const right = await schedulerProvider.execute(meta("verify_booking"), { reference: mine.reference, phone: "+91 98765 43210" }, web());
    expect(right.ok).toBe(true);
    expect(db().prepare("SELECT verified_phone, verified_via FROM conversations WHERE id = ?").get(f.widgetConv)).toEqual({ verified_phone: PHONE, verified_via: "booking_ref" });
  });

  it("verify_booking isn't offered on WhatsApp (the number is already verified)", () => {
    expect(schedulerProvider.listTools({ assistant: assistant(), channel: "whatsapp" }).find((t) => t.name === "verify_booking")?.channels).toEqual(["widget", "app"]);
  });
});

describe("phone numbers", () => {
  it("normalises Indian numbers to the WhatsApp format", () => {
    expect(normalizePhone("98765 43210")).toBe(PHONE);
    expect(normalizePhone("098765-43210")).toBe(PHONE);
    expect(normalizePhone("+91 98765 43210")).toBe(PHONE);
    expect(normalizePhone("0091 9876543210")).toBe(PHONE);
    expect(normalizePhone("12345")).toBeNull();
    expect(normalizePhone("")).toBeNull();
  });
});
