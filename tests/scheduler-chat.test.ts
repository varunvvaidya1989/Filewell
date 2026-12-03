/**
 * The scheduler inside real chat turns (mocked model): find a slot, propose, confirm with a tap, and
 * the identity rules on WhatsApp and the website.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { db, type Booking } from "@/lib/db";
import type { GuardResult } from "@/lib/guardrails";
import { seed } from "./helpers";
import { makeAgentic, promptText, runTurn, toolNames, type Step } from "./agent-helpers";
import { setupScheduler } from "./scheduler-helpers";

const fake = vi.hoisted(() => ({
  steps: [] as Step[],
  calls: [] as { tools?: { name: string }[]; prompt?: unknown }[],
  output: { verdict: "ok", reason: "Fine" } as { verdict: string; reason: string },
}));

vi.mock("@/lib/llm", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/llm")>();
  const { MockLanguageModelV4 } = await import("ai/test");
  const { streamOf } = await import("./agent-helpers");
  return {
    ...actual,
    llmConfigured: () => true,
    agentLanguageModel: () =>
      new MockLanguageModelV4({
        doStream: async (options: unknown) => {
          fake.calls.push(options as (typeof fake.calls)[number]);
          return streamOf(fake.steps.shift() ?? { text: "(script ended)" }) as never;
        },
      }),
  };
});

vi.mock("@/lib/guardrails", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/guardrails")>();
  return {
    ...actual,
    classifyInput: async (): Promise<GuardResult> => ({ stage: "input", verdict: "allow", reason: "ok", by: "model" }),
    checkOutput: async (): Promise<GuardResult> => ({ stage: "output", verdict: fake.output.verdict as GuardResult["verdict"], reason: fake.output.reason, by: "model" }),
    classifyConfirmation: async () => "other" as const,
  };
});

const { runChatTurn } = await import("@/lib/chat");

beforeEach(() => {
  Object.assign(fake, { steps: [], calls: [], output: { verdict: "ok", reason: "Fine" } });
});

// A Monday a few days ahead of the real clock, so it's inside the booking window.
function nextMonday() {
  const d = new Date(Date.now() + 3 * 86_400_000);
  while (d.getUTCDay() !== 1) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}
const DAY = nextMonday();
const START = `${DAY}T11:00:00+05:30`;

type F = ReturnType<typeof seed>;
function setup() {
  const f = seed();
  makeAgentic(f, { timezone: "Asia/Kolkata" });
  setupScheduler(f.assistantId);
  return f;
}
const turn = (f: F, text: string, o: { conv?: "widgetConv" | "whatsappConv" | "appConv"; confirm?: { id: string; decision: "yes" | "no" } } = {}) =>
  runTurn(runChatTurn, { assistantId: f.assistantId, ownerId: f.owner.id, conversationId: f[o.conv || "whatsappConv"], text, action: { confirm: o.confirm } });
const bookings = (f: F) => db().prepare("SELECT * FROM bookings WHERE assistant_id = ? ORDER BY created_at, rowid").all(f.assistantId) as Booking[];

describe("booking in a chat", () => {
  it("offers the scheduler tools only when booking is turned on", async () => {
    const f = setup();
    fake.steps.push({ text: "Hi!" });
    await turn(f, "hello");
    expect(toolNames(fake.calls[0])).toEqual(
      expect.arrayContaining(["find_slots", "book_appointment", "cancel_appointment", "reschedule_appointment", "find_my_bookings"]),
    );
    // No verify_booking on WhatsApp: the number is already verified.
    expect(toolNames(fake.calls[0])).not.toContain("verify_booking");
    db().prepare("UPDATE sched_settings SET status = 'draft' WHERE assistant_id = ?").run(f.assistantId);
    fake.steps.push({ text: "Hi!" });
    await turn(f, "hello");
    expect(toolNames(fake.calls[1])).not.toContain("find_slots");
  });

  it("find → propose → tap Confirm books it, and the reply gets the reference", async () => {
    const f = setup();
    fake.steps.push(
      { tools: [{ name: "find_slots", input: { service: "baal katwana", date_from: DAY, after: "10:30", before: "12:00" } }] },
      { tools: [{ name: "book_appointment", input: { service: "Haircut", start: START, name: "Asha" } }] },
      { text: "Please confirm 11 am on the card." },
    );
    const r1 = await turn(f, "Monday ko 11 baje haircut?");
    // The model saw find_slots' real times.
    expect(promptText(fake.calls[1])).toContain(`${DAY}T11:00:00+05:30`);
    const card = r1.events.find((e) => e.type === "confirm_request")!.card as { id: string; title: string; fields: { label: string; value: string }[] };
    expect(card.title).toBe("Book Haircut");
    expect(card.fields.find((x) => x.label === "Phone")!.value).toMatch(/•/);
    expect(bookings(f)[0]).toMatchObject({ status: "held" });

    fake.steps.push({ text: "Done! See you Monday." });
    const r2 = await turn(f, "Confirm", { confirm: { id: card.id, decision: "yes" } });
    expect(r2.events).toContainEqual({ type: "confirm_resolved", id: card.id, status: "committed" });
    const [b] = bookings(f);
    expect(b).toMatchObject({ status: "confirmed", customer_phone: "919876543210", idempotency_key: card.id });
    // The model is told it's done, with the reference.
    expect(promptText(fake.calls.at(-1)!)).toContain(b.reference);
  });

  it("a phone number in the model's input can't redirect a WhatsApp booking", async () => {
    const f = setup();
    fake.steps.push({ tools: [{ name: "book_appointment", input: { service: "Haircut", start: START, name: "Asha", phone: "9811112222" } }] }, { text: "Please confirm." });
    const r = await turn(f, "book it");
    const card = r.events.find((e) => e.type === "confirm_request")!.card as { fields: { label: string; value: string }[] };
    expect(card.fields.find((x) => x.label === "Phone")!.value).toMatch(/10$/);
    expect(bookings(f)[0].customer_phone).toBe("919876543210");
  });

  it("tapping Change releases the held slot", async () => {
    const f = setup();
    fake.steps.push({ tools: [{ name: "book_appointment", input: { service: "Colour", start: `${DAY}T15:00:00+05:30`, name: "Asha" } }] }, { text: "Please confirm." });
    const r = await turn(f, "colour at 3");
    const card = r.events.find((e) => e.type === "confirm_request")!.card as { id: string };
    fake.steps.push({ text: "Sure, what time instead?" });
    await turn(f, "Change", { confirm: { id: card.id, decision: "no" } });
    expect(bookings(f)[0].status).toBe("expired");
  });

  it("if the booking fails at commit, the customer is told, not given a fake confirmation", async () => {
    const f = setup();
    fake.steps.push({ tools: [{ name: "book_appointment", input: { service: "Colour", start: `${DAY}T15:00:00+05:30`, name: "Asha" } }] }, { text: "Please confirm." });
    const r = await turn(f, "colour at 3");
    const card = r.events.find((e) => e.type === "confirm_request")!.card as { id: string };
    // The hold lapsed and someone else got the time meanwhile.
    const hold = bookings(f)[0];
    db().prepare("UPDATE bookings SET status = 'expired' WHERE id = ?").run(hold.id);
    db()
      .prepare(
        "INSERT INTO bookings (id, assistant_id, reference, service_id, resource_id, start_at, end_at, block_start, block_end, status, customer_phone, created_at, updated_at) VALUES ('bkg_other', ?, 'ZZZ-ZZZ', ?, ?, ?, ?, ?, ?, 'confirmed', '919800000000', 0, 0)",
      )
      .run(f.assistantId, hold.service_id, hold.resource_id, hold.start_at, hold.end_at, hold.block_start, hold.block_end);
    fake.steps.push({ text: "Sorry, that time was just taken. Shall I find another?" });
    const r2 = await turn(f, "Confirm", { confirm: { id: card.id, decision: "yes" } });
    expect(r2.events).toContainEqual({ type: "confirm_resolved", id: card.id, status: "failed" });
    expect(promptText(fake.calls.at(-1)!)).toContain("it failed");
  });
});

describe("identity on the website", () => {
  it("'cancel my booking' without identity: asks to verify (identity_request), and the reply isn't a refusal", async () => {
    const f = setup();
    fake.steps.push({ tools: [{ name: "cancel_appointment", input: { reference: "ABC-DEF" } }] }, { text: "Sure. Please share your booking reference and phone number so I can find it." });
    const r = await turn(f, "Cancel my booking", { conv: "widgetConv" });
    expect(r.events).toContainEqual(expect.objectContaining({ type: "identity_request" }));
    expect(r.shown).toContain("booking reference");
    expect(r.types).not.toContain("confirm_request");
  });

  it("verify_booking in the same turn unlocks the customer's own bookings", async () => {
    const f = setup();
    // An existing booking made on WhatsApp.
    fake.steps.push({ tools: [{ name: "book_appointment", input: { service: "Haircut", start: START, name: "Asha" } }] }, { text: "Please confirm." });
    const r = await turn(f, "book");
    const card = r.events.find((e) => e.type === "confirm_request")!.card as { id: string };
    fake.steps.push({ text: "Booked." });
    await turn(f, "Confirm", { confirm: { id: card.id, decision: "yes" } });
    const ref = bookings(f)[0].reference;

    fake.steps.push(
      { tools: [{ name: "verify_booking", input: { reference: ref, phone: "98765 43210" } }] },
      { tools: [{ name: "find_my_bookings", input: {} }] },
      { text: `You have a haircut booked, ${ref}.` },
    );
    const w = await turn(f, `My booking ${ref}, phone 98765 43210`, { conv: "widgetConv" });
    const results = w.events.filter((e) => e.type === "tool_result").map((e) => [e.tool, e.status]);
    expect(results).toEqual([
      ["verify_booking", "ok"],
      ["find_my_bookings", "ok"],
    ]);
    expect(promptText(fake.calls.at(-1)!)).toContain(ref);
  });

  it("a wrong phone doesn't verify, and doesn't reveal whose booking it is", async () => {
    const f = setup();
    fake.steps.push({ tools: [{ name: "book_appointment", input: { service: "Haircut", start: START, name: "Asha" } }] }, { text: "Please confirm." });
    const card = (await turn(f, "book")).events.find((e) => e.type === "confirm_request")!.card as { id: string };
    fake.steps.push({ text: "Booked." });
    await turn(f, "Confirm", { confirm: { id: card.id, decision: "yes" } });
    const ref = bookings(f)[0].reference;
    fake.steps.push({ tools: [{ name: "verify_booking", input: { reference: ref, phone: "9811112222" } }] }, { tools: [{ name: "find_my_bookings", input: {} }] }, { text: "Hmm." });
    const w = await turn(f, "check", { conv: "widgetConv" });
    expect(w.events.filter((e) => e.type === "tool_result").map((e) => e.status)).toEqual(["error", "denied"]);
    expect(JSON.stringify(fake.calls.at(-1)!.prompt)).not.toContain("Asha");
  });
});

describe("when the calendar is down", () => {
  it("the booking tools go and the model is told to offer a callback", async () => {
    const f = setup();
    // Every resource is on a Google connection that needs reconnecting.
    const t = Date.now();
    db()
      .prepare("INSERT INTO connections (id, assistant_id, provider, label, status, status_changed_at, created_at, updated_at) VALUES ('con_down', ?, 'google', 'Google', 'needs_reconnect', ?, ?, ?)")
      .run(f.assistantId, t, t, t);
    db().prepare("UPDATE sched_resources SET calendar_source = 'google', connection_id = 'con_down', calendar_id = 'x' WHERE assistant_id = ?").run(f.assistantId);
    fake.steps.push({ text: "I can take your details for a callback." });
    await turn(f, "book a haircut");
    expect(toolNames(fake.calls[0])).not.toContain("find_slots");
    expect(promptText(fake.calls[0])).toContain("Online booking is unavailable right now");
  });
});
