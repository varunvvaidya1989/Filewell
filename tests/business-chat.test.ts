/** The assistant is given the business details, so it can answer contact questions. */
import { describe, expect, it, vi } from "vitest";
import { db, type Conversation, type User } from "@/lib/db";
import { seed } from "./helpers";

const seen = vi.hoisted(() => ({ character: "" }));

vi.mock("@/lib/llm", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/llm")>();
  return {
    ...actual,
    llmConfigured: () => true,
    streamChat: (opts: { character: string }) => {
      seen.character = opts.character;
      async function* fullStream() {
        yield { type: "text-delta" as const, text: "Call us on +91 80 4123 4567." };
      }
      return { fullStream: fullStream(), totalUsage: Promise.resolve({ inputTokens: 10, outputTokens: 5 }), finishReason: Promise.resolve("stop") };
    },
  };
});

const { runChatTurn } = await import("@/lib/chat");

async function turnWith(profile: object | null) {
  const f = seed();
  db().prepare("UPDATE assistants SET brand_name = 'Bloom Dental', guardrails = 0, business_profile = ? WHERE id = ?").run(JSON.stringify(profile || {}), f.assistantId);
  const assistant = db().prepare("SELECT * FROM assistants WHERE id = ?").get(f.assistantId) as Parameters<typeof runChatTurn>[0]["assistant"];
  const conversation = db().prepare("SELECT * FROM conversations WHERE id = ?").get(f.widgetConv) as Conversation;
  const owner = db().prepare("SELECT * FROM users WHERE id = ?").get(f.owner.id) as User;
  await new Response(runChatTurn({ assistant, owner, conversation, userText: "What's your phone number?" })).text();
  return seen.character;
}

describe("business details in the prompt", () => {
  it("are included when filled in", async () => {
    const c = await turnWith({ phone: "+91 80 4123 4567", address: "12 MG Road, Bengaluru" });
    expect(c).toContain("<business_details>");
    expect(c).toContain("Phone: +91 80 4123 4567");
    expect(c).toContain("Address: 12 MG Road, Bengaluru");
    expect(c).toContain("Bloom Dental");
  });

  it("are left out when empty", async () => {
    const c = await turnWith(null);
    expect(c).not.toContain("<business_details>");
  });
});
