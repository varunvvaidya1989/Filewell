/** The assistant is given the business details, so it can answer contact questions. */
import { describe, expect, it, vi } from "vitest";
import { db, type Conversation, type User } from "@/lib/db";
import { seed } from "./helpers";

const seen = vi.hoisted(() => ({ character: "", reply: "Call us on +91 80 4123 4567." }));

vi.mock("@/lib/llm", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/llm")>();
  return {
    ...actual,
    llmConfigured: () => true,
    streamChat: (opts: { character: string }) => {
      seen.character = opts.character;
      async function* fullStream() {
        yield { type: "text-delta" as const, text: seen.reply };
      }
      return { fullStream: fullStream(), totalUsage: Promise.resolve({ inputTokens: 10, outputTokens: 5 }), finishReason: Promise.resolve("stop") };
    },
  };
});

// The model-based guardrail checks allow everything here; only the word-for-word leak check runs.
vi.mock("@/lib/guardrails", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/guardrails")>();
  return {
    ...actual,
    classifyInput: async () => ({ stage: "input", verdict: "allow", reason: "", by: "model" }),
    checkOutput: async () => ({ stage: "output", verdict: "ok", reason: "", by: "model" }),
  };
});

const { runChatTurn } = await import("@/lib/chat");

async function turnWith(profile: object | null, guardrails = 0) {
  const f = seed();
  db().prepare("UPDATE assistants SET brand_name = 'Bloom Dental', guardrails = ?, business_profile = ? WHERE id = ?").run(guardrails, JSON.stringify(profile || {}), f.assistantId);
  const assistant = db().prepare("SELECT * FROM assistants WHERE id = ?").get(f.assistantId) as Parameters<typeof runChatTurn>[0]["assistant"];
  const conversation = db().prepare("SELECT * FROM conversations WHERE id = ?").get(f.widgetConv) as Conversation;
  const owner = db().prepare("SELECT * FROM users WHERE id = ?").get(f.owner.id) as User;
  await new Response(runChatTurn({ assistant, owner, conversation, userText: "What's your phone number?" })).text();
  const last = db().prepare("SELECT content, guardrail FROM messages WHERE conversation_id = ? AND role = 'assistant' ORDER BY rowid DESC LIMIT 1").get(f.widgetConv) as { content: string; guardrail: string | null };
  return { character: seen.character, saved: last };
}

describe("business details in the prompt", () => {
  it("are included when filled in", async () => {
    const c = (await turnWith({ phone: "+91 80 4123 4567", address: "12 MG Road, Bengaluru" })).character;
    expect(c).toContain("<business_details>");
    expect(c).toContain("Phone: +91 80 4123 4567");
    expect(c).toContain("Address: 12 MG Road, Bengaluru");
    expect(c).toContain("Bloom Dental");
  });

  it("are left out when empty", async () => {
    const c = (await turnWith(null)).character;
    expect(c).not.toContain("<business_details>");
  });

  it("can be repeated to customers word for word with guardrails on", async () => {
    const about = "Bloom Dental is a family dental clinic in Bengaluru offering check-ups, cleaning, fillings, root canals, braces and whitening for children and adults, open six days a week.";
    seen.reply = `Hi! ${about} How can I help?`;
    try {
      const { character, saved } = await turnWith({ about }, 1);
      expect(character).toContain(about);
      expect(saved.guardrail).toBeNull();
      expect(saved.content).toBe(seen.reply);
    } finally {
      seen.reply = "Call us on +91 80 4123 4567.";
    }
  });
});
