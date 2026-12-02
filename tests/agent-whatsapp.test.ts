/**
 * Agentic mode on WhatsApp, end to end: webhook deliveries in, WhatsApp Cloud API calls out (faked),
 * a scripted model, and a test write tool standing in for bookings.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { db, now, type Conversation } from "@/lib/db";
import type { GuardResult } from "@/lib/guardrails";
import { seed } from "./helpers";
import { makeAgentic, type Step } from "./agent-helpers";

const fake = vi.hoisted(() => ({
  steps: [] as Step[],
  modelCalls: 0,
  commits: 0,
  graph: [] as Record<string, unknown>[],
  failInteractive: false,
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
        doStream: async () => {
          fake.modelCalls++;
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
    checkOutput: async (): Promise<GuardResult> => ({ stage: "output", verdict: "ok", reason: "ok", by: "model" }),
    classifyConfirmation: async () => "other" as const,
  };
});

vi.mock("@/lib/agent/providers", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/agent/providers")>();
  const { z } = await import("zod");
  const book = {
    key: "test.book",
    name: "book",
    provider: "scheduler" as const,
    title: "Book an appointment",
    description: "Book.",
    input: z.object({ when: z.string().meta({ title: "When" }), phone: z.string().optional().meta({ "x-filewell-hidden": true }) }),
    kind: "write" as const,
    risk: "high" as const,
    confirm: true,
    needsIdentity: "customer" as const,
    identityBindings: [{ field: "phone", from: "phone" as const }],
    timeoutMs: 1000,
    maxResultChars: 1000,
    maxCallsPerConversation: 5,
  };
  return {
    PROVIDERS: [
      ...actual.PROVIDERS,
      {
        id: "scheduler" as const,
        listTools: () => [book],
        execute: async () => ({ ok: false as const, code: "denied" as const, message: "" }),
        prepare: async () => ({ state: {} }),
        commit: async () => {
          fake.commits++;
          return { ok: true as const, data: { reference: "B-7" }, text: "Booked, reference B-7" };
        },
      },
    ],
  };
});

// Fake WhatsApp Cloud API: record every message sent.
vi.stubGlobal("fetch", async (_url: string, init: { body: string }) => {
  const body = JSON.parse(init.body) as Record<string, unknown>;
  if (body.type === "interactive" && fake.failInteractive)
    return new Response(JSON.stringify({ error: { message: "Re-engagement message" } }), { status: 400 });
  if (body.type) fake.graph.push(body);
  return new Response(JSON.stringify({ messages: [{ id: "wamid.x" }] }), { status: 200 });
});

const { handleWebhook, channelForAssistant, parseConfirmButton, confirmButtonId } = await import("@/lib/whatsapp");
const { encrypt } = await import("@/lib/secrets");

const CUSTOMER = "919876543210";
let n = 0;

beforeEach(() => {
  fake.steps = [];
  fake.modelCalls = 0;
  fake.commits = 0;
  fake.graph = [];
  fake.failInteractive = false;
});

function setup() {
  const f = seed();
  makeAgentic(f);
  db()
    .prepare(
      `INSERT INTO whatsapp_channels (assistant_id, hook_id, phone_number_id, access_token_enc, app_secret_enc, verify_token, enabled, created_at)
       VALUES (?, ?, '123456789', ?, ?, 'verify', 1, ?)`,
    )
    .run(f.assistantId, `hook_${f.assistantId}`, encrypt("token"), encrypt("a".repeat(32)), now());
  const channel = channelForAssistant(f.assistantId)!;
  const deliver = (message: Record<string, unknown>) =>
    handleWebhook(channel, {
      entry: [{ changes: [{ field: "messages", value: { metadata: { phone_number_id: "123456789" }, contacts: [{ wa_id: CUSTOMER }], messages: [{ from: CUSTOMER, id: `wamid.${++n}`, ...message } as never] } }] }],
    });
  const text = (body: string) => deliver({ type: "text", text: { body } });
  const tap = (id: string, title: string) => deliver({ type: "interactive", interactive: { type: "button_reply", button_reply: { id, title } } });
  const conv = () =>
    db().prepare("SELECT * FROM conversations WHERE assistant_id = ? AND source = 'whatsapp' AND visitor_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1").get(f.assistantId, CUSTOMER) as Conversation;
  return { ...f, text, tap, conv };
}

const texts = () => fake.graph.filter((g) => g.type === "text").map((g) => (g.text as { body: string }).body);
const interactive = () =>
  fake.graph.filter((g) => g.type === "interactive").map((g) => g.interactive as { body: { text: string }; action: { buttons: { reply: { id: string; title: string } }[] } });

describe("confirmation buttons on WhatsApp", () => {
  it("parses only well-formed confirmation button ids", () => {
    expect(parseConfirmButton("cfm_abc123:yes")).toEqual({ id: "cfm_abc123", decision: "yes" });
    expect(parseConfirmButton(confirmButtonId("cfm_x", "no"))).toEqual({ id: "cfm_x", decision: "no" });
    for (const bad of [undefined, "", "cfm_x:maybe", "abc:yes", "cfm_x:yes:extra", "cfm_x yes"]) expect(parseConfirmButton(bad)).toBeNull();
  });

  it("sends the reply, then the card with Confirm / Change buttons", async () => {
    const s = setup();
    fake.steps = [{ tools: [{ name: "book", input: { when: "Saturday 5 pm" } }] }, { text: "Please confirm your appointment." }];
    await s.text("Book me for Saturday 5 pm");
    expect(texts()).toEqual(["Please confirm your appointment."]);
    const [card] = interactive();
    expect(card.body.text).toContain("Book an appointment");
    expect(card.body.text).toContain("When: Saturday 5 pm");
    expect(card.body.text).not.toContain(CUSTOMER); // the bound phone stays off the card
    const ids = card.action.buttons.map((b) => b.reply.id);
    expect(ids).toEqual([expect.stringMatching(/^cfm_[\w-]+:yes$/), expect.stringMatching(/^cfm_[\w-]+:no$/)]);
    expect(card.action.buttons.map((b) => b.reply.title)).toEqual(["Confirm", "Change"]);
  });

  it("a tap on Confirm commits the booking once", async () => {
    const s = setup();
    fake.steps = [{ tools: [{ name: "book", input: { when: "Sat 5 pm" } }] }, { text: "Please confirm." }];
    await s.text("Book Saturday 5 pm");
    const yes = interactive()[0].action.buttons[0].reply;
    fake.steps = [{ text: "Booked! Reference B-7." }];
    await s.tap(yes.id, yes.title);
    expect(fake.commits).toBe(1);
    expect(texts().at(-1)).toBe("Booked! Reference B-7.");
    // Meta re-delivers or the customer taps again: nothing runs twice.
    fake.steps = [{ text: "Already booked." }];
    await s.tap(yes.id, yes.title);
    expect(fake.commits).toBe(1);
  });

  it("falls back to a text card when buttons can't be sent", async () => {
    const s = setup();
    fake.failInteractive = true;
    fake.steps = [{ tools: [{ name: "book", input: { when: "Sat 5 pm" } }] }, { text: "Please confirm." }];
    await s.text("Book Saturday 5 pm");
    expect(texts().at(-1)).toContain("Book an appointment");
    expect(texts().at(-1)).toContain("Reply *yes* to confirm");
    // A typed yes then works.
    fake.steps = [{ text: "Done." }];
    await s.text("yes");
    expect(fake.commits).toBe(1);
  });

  it("uses the customer's language for the buttons", async () => {
    const s = setup();
    fake.steps = [{ tools: [{ name: "book", input: { when: "शनिवार शाम 5 बजे" } }] }, { text: "कृपया पुष्टि करें।" }];
    await s.text("शनिवार शाम 5 बजे अपॉइंटमेंट बुक करें");
    expect(interactive()[0].action.buttons.map((b) => b.reply.title)).toEqual(["पुष्टि करें", "बदलें"]);
  });
});

describe("hand-off on WhatsApp in agentic mode", () => {
  it("the fixed-phrase check still hands over without calling the model", async () => {
    const s = setup();
    await s.text("I want to talk to a real person");
    expect(fake.modelCalls).toBe(0);
    expect(s.conv().mode).toBe("waiting");
    expect(texts()).toHaveLength(1);
  });

  it("request_human from the model hands over and acknowledges once", async () => {
    const s = setup();
    fake.steps = [{ tools: [{ name: "request_human", input: { reason: "Wants the doctor" } }] }];
    await s.text("I would like the dentist to ring me today"); // no fixed phrase matches, so the model decides
    expect(s.conv().mode).toBe("waiting");
    expect(texts()).toEqual([expect.stringContaining("asked the Mehta Dental team")]);
    // While waiting, the assistant stays quiet.
    await s.text("hello?");
    expect(fake.modelCalls).toBe(1);
    expect(texts()).toHaveLength(1);
  });
});
