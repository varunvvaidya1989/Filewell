/**
 * WhatsApp human hand-off end to end: webhook deliveries in, WhatsApp API calls out (faked),
 * inbox actions through the real API routes, and the AI replaced by a controllable fake.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { db, now, type Conversation, type User } from "@/lib/db";
import type { GuardResult } from "@/lib/guardrails";
import { grant, makeUser, seed } from "./helpers";

const fake = vi.hoisted(() => ({
  reply: "Whitening is ₹12,000 [1].",
  streamCalls: 0,
  lastMessages: [] as { role: string; content: string }[],
  wantsHuman: false,
  sent: [] as { to: string; text: string }[],
  signedIn: null as unknown,
}));

vi.mock("@/lib/llm", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/llm")>();
  return {
    ...actual,
    llmConfigured: () => true,
    streamChat: (opts: { messages: { role: string; content: string }[]; signal?: AbortSignal }) => {
      fake.streamCalls++;
      fake.lastMessages = opts.messages;
      async function* fullStream() {
        for (const text of fake.reply.split(" ").map((w) => `${w} `)) {
          await new Promise((r) => setTimeout(r, 2));
          if (opts.signal?.aborted) {
            yield { type: "abort" as const };
            return;
          }
          yield { type: "text-delta" as const, text };
        }
      }
      return { fullStream: fullStream(), totalUsage: Promise.resolve({ inputTokens: 10, outputTokens: 5 }), finishReason: Promise.resolve("stop") };
    },
  };
});

vi.mock("@/lib/guardrails", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/guardrails")>();
  return {
    ...actual,
    classifyInput: async (): Promise<GuardResult> => ({ stage: "input", verdict: "allow", reason: "ok", by: "model", wantsHuman: fake.wantsHuman }),
    checkOutput: async (): Promise<GuardResult> => ({ stage: "output", verdict: "ok", reason: "ok", by: "model" }),
  };
});

vi.mock("@/lib/auth", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth")>();
  return { ...actual, currentUser: async () => fake.signedIn };
});

// Fake WhatsApp Cloud API: record text messages sent to customers.
vi.stubGlobal("fetch", async (_url: string, init: { body: string }) => {
  const body = JSON.parse(init.body);
  if (body.type === "text") fake.sent.push({ to: body.to, text: body.text.body });
  return new Response(JSON.stringify({ messages: [{ id: "wamid.x" }] }), { status: 200 });
});

const { handleWebhook, channelForAssistant } = await import("@/lib/whatsapp");
const { encrypt } = await import("@/lib/secrets");
const { needsReplyCount, HANDOFF_IDLE_MS } = await import("@/lib/handoff");
const replyRoute = await import("@/app/api/conversations/[id]/reply/route");
const handoffRoute = await import("@/app/api/conversations/[id]/handoff/route");
const conversationRoute = await import("@/app/api/conversations/[id]/route");

const CUSTOMER = "919876543210";
let n = 0;

function setup() {
  const f = seed();
  db().prepare("UPDATE assistants SET brand_name = 'CareNest Dental' WHERE id = ?").run(f.assistantId);
  db()
    .prepare(
      `INSERT INTO whatsapp_channels (assistant_id, hook_id, phone_number_id, access_token_enc, app_secret_enc, verify_token, enabled, created_at)
       VALUES (?, ?, '123456789', ?, ?, 'verify', 1, ?)`,
    )
    .run(f.assistantId, `hook_${f.assistantId}`, encrypt("token"), encrypt("a".repeat(32)), now());
  const channel = channelForAssistant(f.assistantId)!;
  const inbound = (text: string, from = CUSTOMER) =>
    handleWebhook(channel, {
      entry: [{ changes: [{ field: "messages", value: { metadata: { phone_number_id: "123456789" }, contacts: [{ wa_id: from, profile: { name: "Priya" } }], messages: [{ from, id: `wamid.${++n}`, type: "text", text: { body: text } }] } }] }],
    });
  const conv = () =>
    // By customer number: seed() also creates an empty WhatsApp conversation in the same millisecond.
    db().prepare("SELECT * FROM conversations WHERE assistant_id = ? AND source = 'whatsapp' AND visitor_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1").get(f.assistantId, CUSTOMER) as Conversation;
  const msgs = () => db().prepare("SELECT role, content, author_id FROM messages WHERE conversation_id = ? ORDER BY created_at, rowid").all(conv().id) as { role: string; content: string; author_id: string | null }[];
  return { ...f, channel, inbound, conv, msgs };
}

const post = (body: unknown) => new Request("http://test.local/x", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const params = (id: string) => ({ params: Promise.resolve({ id }) });
const ACK = "Sure! I've asked the CareNest Dental team to join this chat. Someone will reply here as soon as they can.";

beforeEach(() => {
  fake.reply = "Whitening is ₹12,000 [1].";
  fake.streamCalls = 0;
  fake.wantsHuman = false;
  fake.sent.length = 0;
  fake.signedIn = null;
});

describe("asking for a person", () => {
  it("acknowledges, pauses the AI and flags the chat", async () => {
    const s = setup();
    await s.inbound("Can I talk to a real person please?");
    expect(fake.sent.map((m) => m.text)).toEqual([ACK]);
    expect(fake.streamCalls).toBe(0);
    expect(s.conv().mode).toBe("waiting");
    expect(needsReplyCount(s.assistantId)).toBe(1);

    // While waiting, the customer's messages are kept for the team and the AI stays quiet.
    await s.inbound("It's about my crown");
    expect(fake.sent).toHaveLength(1);
    expect(fake.streamCalls).toBe(0);
    expect(s.msgs().map((m) => m.role)).toEqual(["user", "assistant", "user"]);
  });

  it("is detected in any language by the guardrail model", async () => {
    const s = setup();
    fake.wantsHuman = true;
    await s.inbound("எனக்கு உங்கள் ஊழியரிடம் பேச வேண்டும்");
    expect(fake.sent.map((m) => m.text)).toEqual(["நிச்சயமாக! இந்த உரையாடலில் சேர CareNest Dental குழுவிடம் கூறப்பட்டுள்ளது. விரைவில் ஒருவர் இங்கே பதிலளிப்பார்."]);
    expect(s.conv().mode).toBe("waiting");
  });

  it("isn't triggered by asking whether the assistant is human", async () => {
    const s = setup();
    await s.inbound("are you a human?");
    expect(fake.streamCalls).toBe(1);
    expect(s.conv().mode).toBe("ai");
  });
});

describe("replying from the inbox", () => {
  it("sends the team's reply on WhatsApp and keeps the AI quiet", async () => {
    const s = setup();
    await s.inbound("I want to speak to someone from your team");
    fake.signedIn = s.owner;
    const res = await replyRoute.POST(post({ text: "Hi Priya, this is Meera. How can I help?" }), params(s.conv().id));
    expect(res.status).toBe(201);
    expect(fake.sent.at(-1)).toEqual({ to: CUSTOMER, text: "Hi Priya, this is Meera. How can I help?" });
    expect(s.conv()).toMatchObject({ mode: "human", handled_by: s.owner.id });
    expect(s.msgs().at(-1)).toMatchObject({ role: "agent", author_id: s.owner.id });
    expect(needsReplyCount(s.assistantId)).toBe(0);

    // The customer answers: it waits for the team, not the AI.
    await s.inbound("My crown came loose");
    expect(fake.streamCalls).toBe(0);
    expect(needsReplyCount(s.assistantId)).toBe(1);

    const view = (await (await conversationRoute.GET(new Request("http://test.local/x"), params(s.conv().id))).json()) as {
      messages: { role: string; author_name: string | null }[];
      handoff: { mode: string; needsReply: boolean; canReply: boolean; windowOpen: boolean };
    };
    expect(view.handoff).toMatchObject({ mode: "human", needsReply: true, canReply: true, windowOpen: true });
    expect(view.messages.find((m) => m.role === "agent")?.author_name).toBe(s.owner.name);
  });

  it("can take over a chat before the customer asks", async () => {
    const s = setup();
    await s.inbound("How much is whitening?");
    expect(fake.streamCalls).toBe(1);
    fake.signedIn = s.owner;
    await handoffRoute.POST(post({ action: "take" }), params(s.conv().id));
    expect(s.conv().mode).toBe("human");
    await s.inbound("ok and the kit?");
    expect(fake.streamCalls).toBe(1);
  });

  it("hands back to the AI, which sees the team's replies", async () => {
    const s = setup();
    await s.inbound("talk to a person");
    fake.signedIn = s.owner;
    await replyRoute.POST(post({ text: "Your crown appointment is booked for Friday." }), params(s.conv().id));
    await handoffRoute.POST(post({ action: "release" }), params(s.conv().id));
    expect(s.conv().mode).toBe("ai");
    await s.inbound("thanks! how much is whitening?");
    expect(fake.streamCalls).toBe(1);
    expect(fake.sent.at(-1)?.text).toBe("Whitening is ₹12,000.");
    expect(fake.lastMessages.some((m) => m.role === "assistant" && m.content.includes("(Reply from the team) Your crown appointment is booked for Friday."))).toBe(true);
  });

  it("lets the AI answer again if nobody from the business replies for a while", async () => {
    const s = setup();
    await s.inbound("talk to a person");
    db().prepare("UPDATE conversations SET handoff_at = ? WHERE id = ?").run(now() - HANDOFF_IDLE_MS - 1000, s.conv().id);
    await s.inbound("hello? how much is whitening?");
    expect(fake.streamCalls).toBe(1);
    expect(s.conv().mode).toBe("ai");
  });

  it("respects WhatsApp's 24-hour reply window", async () => {
    const s = setup();
    await s.inbound("talk to a person");
    db().prepare("UPDATE conversations SET last_customer_at = ? WHERE id = ?").run(now() - 25 * 60 * 60 * 1000, s.conv().id);
    fake.signedIn = s.owner;
    const res = await replyRoute.POST(post({ text: "Sorry for the delay!" }), params(s.conv().id));
    expect(res.status).toBe(409);
    expect(fake.sent.map((m) => m.text)).not.toContain("Sorry for the delay!");
  });
});

describe("who can reply", () => {
  async function waitingChat() {
    const s = setup();
    await s.inbound("talk to a person");
    return s;
  }
  const reply = (s: Awaited<ReturnType<typeof waitingChat>>, user: User) => {
    fake.signedIn = user;
    return replyRoute.POST(post({ text: "Hello from the team" }), params(s.conv().id));
  };

  it("clients with Reply on WhatsApp can; inbox-only clients and strangers can't", async () => {
    const s = await waitingChat();
    const reader = makeUser();
    grant(reader, s.assistantId, ["inbox"]);
    const replier = makeUser();
    grant(replier, s.assistantId, ["reply"]);
    expect((await reply(s, makeUser())).status).toBe(404);
    expect((await reply(s, reader)).status).toBe(403);
    fake.signedIn = reader;
    expect((await handoffRoute.POST(post({ action: "take" }), params(s.conv().id))).status).toBe(403);
    expect((await reply(s, replier)).status).toBe(201);
  });

  it("only WhatsApp chats can be replied to", async () => {
    const f = seed();
    fake.signedIn = f.owner;
    expect((await replyRoute.POST(post({ text: "hi" }), params(f.widgetConv))).status).toBe(400);
    expect((await handoffRoute.POST(post({ action: "take" }), params(f.widgetConv))).status).toBe(400);
  });
});
