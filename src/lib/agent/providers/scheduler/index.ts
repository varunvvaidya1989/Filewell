import "server-only";
import { z } from "zod";
import { db } from "@/lib/db";
import type { Assistant, Booking } from "@/lib/db";
import { maskPhone } from "../../confirm-card";
import type { Channel, Prepared, ToolContext, ToolFailure, ToolMeta, ToolOutcome, ToolProvider } from "../../types";
import { CalendarError } from "./google-calendar";
import {
  activeCountFor,
  availableSlots,
  BookingError,
  byReference,
  cancelConfirmed,
  cancelHoldExpiry,
  confirmHold,
  holdSlot,
  readableResources,
  releaseHold,
  scheduleHoldExpiry,
  syncBooking,
  upcomingFor,
} from "./bookings";
import { loadConfig, matchService, normalizePhone, publicName, type SchedulerConfig } from "./store";
import { addDays, formatLocal, isLocalDate, localParts, localToUtc, parseHhmm, toLocalIso } from "./time";

/**
 * The Filewell Scheduler as tools (docs/design/agentic-assistant.md §4.2, Phase 2).
 * Availability is computed in code; the model only ever offers times find_slots returned, and every
 * change is a confirmed write whose card is written here, from the stored input.
 */

const MAX_SLOTS_SHOWN = 12;

const isoStart = z
  .string()
  .trim()
  .min(16)
  .max(40)
  .describe("Start time exactly as find_slots returned it, e.g. 2026-12-05T17:00:00+05:30");
const reference = z.string().trim().min(6).max(16).describe("Booking reference, e.g. K7Q-4M2").meta({ title: "Reference" });

const inputs = {
  find_slots: z.object({
    service: z.string().trim().min(1).max(100).describe("Service name as the business calls it"),
    date_from: z.string().trim().describe("First local date to search, YYYY-MM-DD"),
    date_to: z.string().trim().optional().describe("Last local date to search, YYYY-MM-DD (default: same as date_from; at most 14 days later)"),
    after: z.string().trim().optional().describe("Earliest local time, HH:MM 24-hour (e.g. 16:00 for 'evening')"),
    before: z.string().trim().optional().describe("Latest local start time, HH:MM 24-hour"),
    staff: z.string().trim().max(80).optional().describe("Only if the customer asked for a particular person or room"),
  }),
  book: z.object({
    service: z.string().trim().min(1).max(100).meta({ title: "Service" }),
    start: isoStart.meta({ title: "When", format: "date-time" }),
    name: z.string().trim().min(1).max(80).describe("Customer's name").meta({ title: "Name" }),
    phone: z
      .string()
      .trim()
      .max(20)
      .optional()
      .describe("Customer's phone number. Leave out if the customer's phone is already verified.")
      .meta({ title: "Phone", "x-filewell-format": "phone" }),
    note: z.string().trim().max(200).optional().describe("Short note for the business. Never health details.").meta({ title: "Note" }),
  }),
  reschedule: z.object({ reference, new_start: isoStart.meta({ title: "New time", format: "date-time" }) }),
  cancel: z.object({ reference }),
  mine: z.object({}),
  verify: z.object({
    reference,
    phone: z.string().trim().min(6).max(20).describe("Phone number the booking was made with").meta({ title: "Phone", "x-filewell-format": "phone" }),
  }),
};

const base = { provider: "scheduler" as const, timeoutMs: 15_000, maxResultChars: 4_000 };

const serviceLine = (s: { name: string; duration_min: number; price_text: string | null }) =>
  `${s.name} (${s.duration_min} min${s.price_text ? `, ${s.price_text}` : ""})`;

function serviceList(cfg: SchedulerConfig): string {
  const list = bookable(cfg).map(serviceLine).join("; ");
  return list.length > 700 ? `${list.slice(0, 700)}…` : list;
}

/** Services that can be booked online now: active, bookable, and at least one resource whose calendar can be read. */
function bookable(cfg: SchedulerConfig) {
  return cfg.services.filter((s) => s.bookable_online && readableResources(cfg, s.resourceIds).length > 0);
}

function metas(cfg: SchedulerConfig): ToolMeta[] {
  const services = serviceList(cfg);
  const s = cfg.settings;
  return [
    {
      ...base,
      key: "scheduler.find_slots",
      name: "find_slots",
      title: "Checking available times",
      description: `Find free appointment times. Services: ${services}. When the customer names a time, set after and before to that time (e.g. both 17:00 for "5 pm"). Only offer times this returns, in the customer's words (e.g. "5 pm Saturday"). If nothing fits, offer the alternatives it returns.`,
      input: inputs.find_slots,
      kind: "read",
      risk: "low",
      confirm: false,
      needsIdentity: "none",
      maxCallsPerConversation: 25,
    },
    {
      ...base,
      key: "scheduler.book",
      name: "book_appointment",
      title: "Book appointment",
      description:
        "Book a time find_slots returned. Needs the customer's name, and their phone number unless it's already verified. The customer then sees a confirmation card; the booking happens only when they confirm. When the customer asked for a time that is free and you have these details, call this straight away: the card is how they confirm, so don't first ask \"shall I book it?\".",
      input: inputs.book,
      kind: "write",
      risk: "high",
      confirm: true,
      needsIdentity: "none",
      maxCallsPerConversation: 6,
    },
    {
      ...base,
      key: "scheduler.reschedule",
      name: "reschedule_appointment",
      title: "Change appointment",
      description: `Move the customer's booking to a new time find_slots returned (same service). Allowed until ${Math.round(s.cancel_window_min / 60)} hours before the appointment. The customer confirms on a card.`,
      input: inputs.reschedule,
      kind: "write",
      risk: "high",
      confirm: true,
      needsIdentity: "customer",
      maxCallsPerConversation: 4,
    },
    {
      ...base,
      key: "scheduler.cancel",
      name: "cancel_appointment",
      title: "Cancel appointment",
      description: `Cancel the customer's booking. Allowed until ${Math.round(s.cancel_window_min / 60)} hours before the appointment; after that, offer the team. The customer confirms on a card.`,
      input: inputs.cancel,
      kind: "write",
      risk: "high",
      confirm: true,
      needsIdentity: "customer",
      maxCallsPerConversation: 4,
    },
    {
      ...base,
      key: "scheduler.find_my_booking",
      name: "find_my_bookings",
      title: "Finding your bookings",
      description: "List the verified customer's upcoming bookings (reference, service, time).",
      input: inputs.mine,
      kind: "read",
      risk: "low",
      confirm: false,
      needsIdentity: "customer",
      maxCallsPerConversation: 10,
    },
    {
      ...base,
      key: "scheduler.verify_booking",
      name: "verify_booking",
      title: "Checking your booking",
      description:
        "On the website, confirm who the customer is from a booking reference plus the phone number it was booked with. Needed before showing, changing or cancelling their bookings.",
      input: inputs.verify,
      kind: "read",
      risk: "low",
      confirm: false,
      needsIdentity: "none",
      maxCallsPerConversation: 5,
      channels: ["widget", "app"],
    },
  ];
}

function enabledFor(assistant: Assistant): SchedulerConfig | null {
  const cfg = loadConfig(assistant.id);
  return cfg.settings.status === "active" && cfg.services.length ? cfg : null;
}

const fail = (code: ToolFailure["code"], message: string): ToolFailure => ({ ok: false, code, message });

function toFailure(e: unknown): ToolFailure {
  if (e instanceof BookingError)
    return fail(e.code === "unavailable" ? "unavailable" : e.code, e.code === "unavailable" ? "Booking is unavailable right now. Offer a callback from the team." : e.message);
  if (e instanceof CalendarError) return fail("unavailable", "The calendar can't be checked right now. Offer a callback from the team instead of promising a time.");
  throw e;
}

/** A start time from the model: ISO with offset, or a local date-time without one (read in the business's timezone). */
function parseStart(s: string, tz: string): number | null {
  const local = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}):(\d{2})(?::\d{2})?$/.exec(s.trim());
  if (local) return localToUtc(local[1], Number(local[2]) * 60 + Number(local[3]), tz);
  const t = Date.parse(s);
  return Number.isNaN(t) ? null : t;
}

function spread<T>(items: T[], n: number): T[] {
  if (items.length <= n) return items;
  const out: T[] = [];
  for (let i = 0; i < n; i++) out.push(items[Math.floor((i * items.length) / n)]);
  return out;
}

const describeBooking = (b: Booking, cfg: SchedulerConfig, tz: string, locale: string) => {
  const service = cfg.services.find((s) => s.id === b.service_id);
  const resource = cfg.resources.find((r) => r.id === b.resource_id);
  return {
    reference: b.reference,
    service: service?.name || "Appointment",
    start: toLocalIso(b.start_at, tz),
    when: formatLocal(b.start_at, tz, locale),
    with: publicName(resource) ?? undefined,
  };
};

function ownBooking(ctx: ToolContext, ref: string): Booking | ToolFailure {
  const b = byReference(ctx.assistant.id, ref);
  // Not found and someone else's look the same, so a reference can't be probed.
  if (!b || !ctx.identity || b.customer_phone !== ctx.identity.phone || (b.test && !ctx.playground)) return fail("not_found", "No booking with that reference for this customer.");
  if (b.status !== "confirmed") return fail("conflict", `That booking is ${b.status}.`);
  if (b.end_at <= ctx.now) return fail("outside_rules", "That appointment is in the past.");
  return b;
}

function insideCancelWindow(b: Booking, cfg: SchedulerConfig, at: number) {
  return b.start_at - at >= cfg.settings.cancel_window_min * 60_000;
}

const windowHours = (cfg: SchedulerConfig) => {
  const h = cfg.settings.cancel_window_min / 60;
  return Number.isInteger(h) ? String(h) : h.toFixed(1);
};
const policyNote = (cfg: SchedulerConfig) => `You can change or cancel up to ${windowHours(cfg)} hours before.`;

type HoldState = { holdId: string };
type CancelState = { bookingId: string };

export const schedulerProvider: ToolProvider = {
  id: "scheduler",

  listTools({ assistant }: { assistant: Assistant; channel: Channel }) {
    const cfg = enabledFor(assistant);
    if (!cfg || !bookable(cfg).length) return [];
    return metas(cfg);
  },

  notes({ assistant }) {
    const cfg = enabledFor(assistant);
    if (cfg && !bookable(cfg).length)
      return ["Online booking is unavailable right now (the calendar can't be reached). Don't promise times: offer to take the customer's details for a callback."];
    return [];
  },

  async execute(meta, input, ctx): Promise<ToolOutcome> {
    const cfg = enabledFor(ctx.assistant);
    if (!cfg) return fail("unavailable", "Booking isn't available.");
    const tz = ctx.timezone;

    if (meta.key === "scheduler.find_slots") {
      const i = input as z.infer<typeof inputs.find_slots>;
      const service = matchService(bookable(cfg), i.service);
      if (!service) return fail("not_found", `Unknown service. Bookable services: ${bookable(cfg).map((s) => s.name).join(", ")}.`);
      if (!isLocalDate(i.date_from) || (i.date_to && !isLocalDate(i.date_to))) return fail("invalid_input", "Dates must be YYYY-MM-DD.");
      const today = localParts(ctx.now, tz).date;
      const dateFrom = i.date_from < today ? today : i.date_from;
      let dateTo = i.date_to && i.date_to >= dateFrom ? i.date_to : dateFrom;
      if (dateTo > addDays(dateFrom, 14)) dateTo = addDays(dateFrom, 14);
      const after = i.after ? parseHhmm(i.after) : null;
      const before = i.before ? parseHhmm(i.before) : null;
      if ((i.after && after == null) || (i.before && before == null)) return fail("invalid_input", "Times must be HH:MM (24-hour).");
      let resourceIds: string[] | undefined;
      if (i.staff) {
        const q = i.staff.toLowerCase();
        resourceIds = cfg.resources.filter((r) => publicName(r)?.toLowerCase().includes(q)).map((r) => r.id);
        if (!resourceIds.length) return fail("not_found", "No one by that name takes bookings. Search without a staff name.");
      }
      const inWindow = (start: number) => {
        const m = localParts(start, tz).minutes;
        return (after == null || m >= after) && (before == null || m <= before);
      };
      try {
        const from = localToUtc(dateFrom, 0, tz);
        const to = localToUtc(addDays(dateTo, 1), 0, tz) - 1;
        const all = await availableSlots(cfg, service, from, to, { tz, at: ctx.now, includeTest: ctx.playground, resourceIds });
        const matching = all.filter((s) => inWindow(s.start));
        const show = (list: typeof all) =>
          spread(list, MAX_SLOTS_SHOWN).map((s) => {
            const names = s.resourceIds.map((id) => publicName(cfg.resources.find((r) => r.id === id))).filter(Boolean) as string[];
            return { start: toLocalIso(s.start, tz), label: formatLocal(s.start, tz, ctx.locale), ...(names.length ? { with: names.slice(0, 3) } : {}) };
          });
        const data: Record<string, unknown> = {
          service: service.name,
          duration_min: service.duration_min,
          ...(service.price_text ? { price: service.price_text } : {}),
          timezone: tz,
          slots: show(matching),
        };
        if (matching.length > MAX_SLOTS_SHOWN) {
          data.more_available = true;
          data.note = "Only some free times are listed. A time missing from this list may still be free: to check a specific time, search again with after and before set to it.";
        }
        if (!matching.length) {
          // Nothing in the asked window: the next free times within a week after it.
          const next = await availableSlots(cfg, service, to + 1, localToUtc(addDays(dateTo, 8), 0, tz), { tz, at: ctx.now, includeTest: ctx.playground, resourceIds, limit: 60 });
          data.alternatives = show(spread(next, 6));
          data.note = all.length ? "No free time in the asked hours that day; other times that day are in alternatives_same_day." : "Nothing free in the asked dates.";
          if (all.length) data.alternatives_same_day = show(spread(all, 6));
        }
        // Evidence for the output check: every time the model may offer, alternatives included.
        const labels = (key: string) => ((data[key] as { label: string; with?: string[] }[] | undefined) || []).map((s) => (s.with ? `${s.label} (${s.with.join(", ")})` : s.label)).join("; ");
        // The service's length and price come from the tool description, so they're evidence too.
        const text = [
          serviceLine(service),
          labels("slots") && `Free times for ${service.name}: ${labels("slots")}`,
          !matching.length && `Nothing free for ${service.name} in the asked ${all.length ? "hours" : "dates"}`,
          labels("alternatives_same_day") && `Other free times that day: ${labels("alternatives_same_day")}`,
          labels("alternatives") && `Next free times: ${labels("alternatives")}`,
        ]
          .filter(Boolean)
          .join(". ");
        return { ok: true, data, text };
      } catch (e) {
        return toFailure(e);
      }
    }

    if (meta.key === "scheduler.find_my_booking") {
      if (!ctx.identity) return fail("identity_required", "Verify the customer first.");
      const list = upcomingFor(ctx.assistant.id, ctx.identity.phone, { includeTest: ctx.playground, at: ctx.now }).map((b) => describeBooking(b, cfg, tz, ctx.locale));
      return { ok: true, data: { bookings: list }, text: list.map((b) => `${b.reference}: ${b.service}, ${b.when}`).join("; ") };
    }

    if (meta.key === "scheduler.verify_booking") {
      const i = input as z.infer<typeof inputs.verify>;
      const phone = normalizePhone(i.phone);
      const b = byReference(ctx.assistant.id, i.reference);
      if (!phone || !b || b.customer_phone !== phone || (b.test && !ctx.playground))
        return fail("not_found", "That reference and phone number don't match a booking. Ask the customer to check both.");
      db().prepare("UPDATE conversations SET verified_phone = ?, verified_via = 'booking_ref' WHERE id = ?").run(phone, ctx.conversation.id);
      return { ok: true, data: { verified: true }, text: "" };
    }

    return fail("not_found", "Unknown tool");
  },

  async prepare(meta, input, ctx): Promise<Prepared | ToolFailure> {
    const cfg = enabledFor(ctx.assistant);
    if (!cfg) return fail("unavailable", "Booking isn't available.");
    const tz = ctx.timezone;
    const when = (ms: number) => formatLocal(ms, tz, ctx.locale);

    try {
      if (meta.key === "scheduler.book") {
        const i = input as z.infer<typeof inputs.book>;
        const service = matchService(bookable(cfg), i.service);
        if (!service) return fail("not_found", `Unknown service. Bookable services: ${bookable(cfg).map((s) => s.name).join(", ")}.`);
        const start = parseStart(i.start, tz);
        if (start == null) return fail("invalid_input", "Use a start time exactly as find_slots returned it.");
        // The verified number always wins over one typed into the chat.
        const phone = ctx.identity?.phone ?? normalizePhone(i.phone);
        if (!phone) return fail("invalid_input", "Ask the customer for their phone number first.");
        if (!ctx.playground && activeCountFor(ctx.assistant.id, phone, ctx.now) >= cfg.settings.max_active_per_customer)
          return fail("outside_rules", `This customer already has ${cfg.settings.max_active_per_customer} upcoming bookings, the most allowed. Offer to change one or to connect them with the team.`);
        const slots = await availableSlots(cfg, service, start, start, { tz, at: ctx.now, includeTest: ctx.playground });
        const slot = slots.find((s) => s.start === start);
        if (!slot) return fail("conflict", "That time isn't free. Call find_slots again and offer what it returns.");
        const hold = holdSlot({ cfg, service, slot, phone, name: i.name, conversationId: ctx.conversation.id, test: ctx.playground, at: ctx.now });
        scheduleHoldExpiry(hold);
        const resource = cfg.resources.find((r) => r.id === hold.resource_id);
        const fields = [
          { label: "Service", value: service.name },
          { label: "When", value: when(start) },
          ...(publicName(resource) ? [{ label: "With", value: publicName(resource)! }] : []),
          { label: "Name", value: i.name },
          { label: "Phone", value: maskPhone(phone) },
          ...(i.note ? [{ label: "Note", value: i.note }] : []),
        ];
        return { card: { title: `Book ${service.name}`, fields, note: policyNote(cfg) }, state: { holdId: hold.id } satisfies HoldState, expiresAt: hold.hold_expires_at! };
      }

      if (meta.key === "scheduler.reschedule") {
        const i = input as z.infer<typeof inputs.reschedule>;
        const b = ownBooking(ctx, i.reference);
        if ("ok" in b) return b;
        if (!insideCancelWindow(b, cfg, ctx.now)) return fail("outside_rules", `Changes are allowed until ${windowHours(cfg)} hours before the appointment. Offer to connect the customer with the team.`);
        const service = cfg.services.find((s) => s.id === b.service_id);
        if (!service) return fail("unavailable", "This service can't be booked online any more. Offer the team.");
        const start = parseStart(i.new_start, tz);
        if (start == null) return fail("invalid_input", "Use a start time exactly as find_slots returned it.");
        const slots = await availableSlots(cfg, service, start, start, { tz, at: ctx.now, includeTest: ctx.playground, exclude: [b.id] });
        const slot = slots.find((s) => s.start === start);
        if (!slot) return fail("conflict", "That time isn't free. Call find_slots again and offer what it returns.");
        // Prefer keeping the same person.
        if (slot.resourceIds.includes(b.resource_id)) slot.resourceIds = [b.resource_id, ...slot.resourceIds.filter((r) => r !== b.resource_id)];
        const hold = holdSlot({ cfg, service, slot, phone: b.customer_phone, name: b.customer_name, conversationId: ctx.conversation.id, test: Boolean(b.test), rescheduleOf: b, at: ctx.now });
        scheduleHoldExpiry(hold);
        return {
          card: {
            title: `Change booking ${b.reference}`,
            fields: [
              { label: "Service", value: service.name },
              { label: "From", value: when(b.start_at) },
              { label: "To", value: when(start) },
            ],
            note: policyNote(cfg),
          },
          state: { holdId: hold.id } satisfies HoldState,
          expiresAt: hold.hold_expires_at!,
        };
      }

      if (meta.key === "scheduler.cancel") {
        const i = input as z.infer<typeof inputs.cancel>;
        const b = ownBooking(ctx, i.reference);
        if ("ok" in b) return b;
        if (!insideCancelWindow(b, cfg, ctx.now)) return fail("outside_rules", `Cancelling is allowed until ${windowHours(cfg)} hours before the appointment. Offer to connect the customer with the team.`);
        const d = describeBooking(b, cfg, tz, ctx.locale);
        return {
          card: { title: `Cancel booking ${b.reference}`, fields: [{ label: "Service", value: d.service }, { label: "When", value: d.when }] },
          state: { bookingId: b.id } satisfies CancelState,
        };
      }
    } catch (e) {
      return toFailure(e);
    }
    return fail("not_found", "Unknown tool");
  },

  async commit(meta, _input, prepared, ctx): Promise<ToolOutcome> {
    const cfg = loadConfig(ctx.assistant.id);
    const tz = ctx.timezone;
    const key = ctx.idempotencyKey!;
    try {
      if (meta.key === "scheduler.book" || meta.key === "scheduler.reschedule") {
        const { holdId } = prepared as HoldState;
        const b = confirmHold(ctx.assistant.id, holdId, key, ctx.now);
        cancelHoldExpiry(holdId);
        let calendar = "not_applicable";
        if (b.sync_status !== "not_applicable") calendar = (await syncBooking(ctx.assistant.id, b.id, "upsert", { tz })) ? "added" : "will_retry";
        // The old booking's event goes whatever calendar the new one is on (a move to another resource's
        // Filewell-only calendar still removes the event from the first resource's Google calendar).
        if (b.rescheduled_from) {
          const old = db().prepare("SELECT test, ext_event_id FROM bookings WHERE id = ? AND assistant_id = ?").get(b.rescheduled_from, ctx.assistant.id) as
            | { test: number; ext_event_id: string | null }
            | undefined;
          if (old && !old.test && old.ext_event_id) await syncBooking(ctx.assistant.id, b.rescheduled_from, "delete", { tz });
        }
        const d = describeBooking(b, cfg, tz, ctx.locale);
        const verb = meta.key === "scheduler.book" ? "Booked" : "Moved to";
        return { ok: true, data: { ...d, status: "confirmed", test: b.test ? true : undefined, calendar }, text: `${verb} ${d.service} on ${d.when}, reference ${d.reference}` };
      }
      if (meta.key === "scheduler.cancel") {
        const { bookingId } = prepared as CancelState;
        const b = cancelConfirmed(ctx.assistant.id, bookingId, ctx.now);
        if (!b.test && b.ext_event_id) await syncBooking(ctx.assistant.id, b.id, "delete", { tz });
        const d = describeBooking(b, cfg, tz, ctx.locale);
        return { ok: true, data: { ...d, status: "cancelled" }, text: `Cancelled ${d.service} on ${d.when} (${d.reference})` };
      }
    } catch (e) {
      if (e instanceof BookingError) return fail(e.code === "unavailable" ? "unavailable" : e.code, e.message);
      throw e;
    }
    return fail("not_found", "Unknown tool");
  },

  async release(meta, prepared, ctx) {
    if (meta.key !== "scheduler.book" && meta.key !== "scheduler.reschedule") return;
    const s = prepared as HoldState | undefined;
    if (!s?.holdId) return;
    releaseHold(ctx.assistant.id, s.holdId);
    cancelHoldExpiry(s.holdId);
  },
};
