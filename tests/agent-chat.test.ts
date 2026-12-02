/**
 * Agentic turns with the built-in tools. The model is a scripted mock (it calls the tools we tell it
 * to), so these tests cover the plumbing: events, storage, usage, guardrails around tools, hand-off.
 * Whether a real model picks the right tool is covered by the evals in tests/agent-evals.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { db, now } from "@/lib/db";
import type { GuardResult } from "@/lib/guardrails";
import { seed } from "./helpers";
import { makeAgentic, promptText, runTurn, streamOf, toolNames, type Step } from "./agent-helpers";

const fake = vi.hoisted(() => ({
  steps: [] as Step[],
  calls: [] as { tools?: { name: string }[]; prompt?: unknown }[],
  ragCalls: 0,
  input: { verdict: "allow", reason: "About the business" } as { verdict: string; reason: string },
  inputDelayMs: 1,
  output: { verdict: "ok", reason: "Fine" } as { verdict: string; reason: string },
  outputSources: [] as string[],
}));

vi.mock("@/lib/llm", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/llm")>();
  const { MockLanguageModelV4 } = await import("ai/test");
  const { streamOf: toStream } = await import("./agent-helpers");
  return {
    ...actual,
    llmConfigured: () => true,
    agentLanguageModel: () =>
      new MockLanguageModelV4({
        doStream: async (options: unknown) => {
          fake.calls.push(options as (typeof fake.calls)[number]);
          return toStream(fake.steps.shift() ?? { text: "(script ended)" }) as never;
        },
      }),
    streamChat: () => {
      fake.ragCalls++;
      async function* fullStream() {
        yield { type: "text-delta" as const, text: "RAG answer." };
      }
      return { fullStream: fullStream(), totalUsage: Promise.resolve({ inputTokens: 10, outputTokens: 5 }), finishReason: Promise.resolve("stop") };
    },
  };
});

vi.mock("@/lib/guardrails", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/guardrails")>();
  return {
    ...actual,
    classifyInput: async (): Promise<GuardResult> => {
      await new Promise((r) => setTimeout(r, fake.inputDelayMs));
      return { stage: "input", verdict: fake.input.verdict as GuardResult["verdict"], reason: fake.input.reason, by: "model" };
    },
    checkOutput: async (_ctx: unknown, _q: string, _reply: string, sourcesText: string): Promise<GuardResult> => {
      fake.outputSources.push(sourcesText);
      return { stage: "output", verdict: fake.output.verdict as GuardResult["verdict"], reason: fake.output.reason, by: "model" };
    },
  };
});

const { runChatTurn } = await import("@/lib/chat");

beforeEach(() => {
  fake.steps = [];
  fake.calls = [];
  fake.ragCalls = 0;
  fake.input = { verdict: "allow", reason: "About the business" };
  fake.inputDelayMs = 1;
  fake.output = { verdict: "ok", reason: "Fine" };
  fake.outputSources = [];
});

function setup(extra: Record<string, unknown> = {}) {
  const f = seed();
  makeAgentic(f, extra);
  return f;
}
const turn = (f: ReturnType<typeof setup>, text: string, conv: "widgetConv" | "whatsappConv" | "appConv" = "widgetConv") =>
  runTurn(runChatTurn, { assistantId: f.assistantId, ownerId: f.owner.id, conversationId: f[conv], text });

const count = (sql: string, ...args: unknown[]) => (db().prepare(sql).get(...args) as { n: number }).n;

describe("agentic loop", () => {
  it("runs a tool, then answers, and records events, tools, steps and usage", async () => {
    const f = setup();
    fake.steps = [{ tools: [{ name: "search_knowledge", input: { query: "sunday timings" } }] }, { text: "We're open 9 to 6 on Sundays." }];
    const r = await turn(f, "Are you open on Sunday?");

    expect(r.types).toEqual(expect.arrayContaining(["meta", "tool_call", "tool_result", "text", "done"]));
    expect(r.types.indexOf("tool_call")).toBeLessThan(r.types.indexOf("text"));
    expect(r.shown).toBe("We're open 9 to 6 on Sundays.");
    // Visitors don't get tool input or output.
    const call = r.events.find((e) => e.type === "tool_call")!;
    expect(call.input).toBeUndefined();
    expect(call.title).toBe("Searching our information");

    expect(JSON.parse(r.last!.tools!)).toEqual([expect.objectContaining({ tool: "search_knowledge", status: "ok" })]);
    expect(r.last!.steps).toBe(2);
    expect(count("SELECT COUNT(*) n FROM usage_events WHERE user_id = ? AND kind = 'message'", f.owner.id)).toBe(1);
    expect(count("SELECT COUNT(*) n FROM usage_events WHERE user_id = ? AND kind = 'model_call' AND model LIKE '%sonnet%'", f.owner.id)).toBe(2);
    // Audited, with the payload encrypted.
    const audit = db().prepare("SELECT * FROM tool_calls WHERE conversation_id = ?").all(f.widgetConv) as { status: string; phase: string; payload_enc: string }[];
    expect(audit).toEqual([expect.objectContaining({ status: "ok", phase: "execute" })]);
    expect(audit[0].payload_enc).not.toContain("sunday");
  });

  it("offers the built-in tools in a fixed order (stable prompt cache)", async () => {
    const f = setup();
    fake.steps = [{ text: "Hello!" }];
    await turn(f, "hi");
    expect(toolNames(fake.calls[0])).toEqual(["capture_lead", "request_human", "search_knowledge"]);
  });

  it("leaves out tools the owner switched off", async () => {
    const f = setup();
    db().prepare("INSERT INTO assistant_tools (assistant_id, tool_key, enabled, updated_at) VALUES (?, 'builtin.capture_lead', 0, ?)").run(f.assistantId, now());
    fake.steps = [{ text: "Hello!" }];
    await turn(f, "hi");
    expect(toolNames(fake.calls[0])).not.toContain("capture_lead");
  });

  it("gives the model the date, channel and privacy notice after the cached prefix", async () => {
    const f = setup({ consent_text: "We only use your number to call you back." });
    fake.steps = [{ text: "Hi" }];
    await turn(f, "hello", "whatsappConv");
    const p = promptText(fake.calls[0]);
    expect(p).toContain("<turn_context>");
    expect(p).toContain("Channel: WhatsApp");
    expect(p).toContain("Customer phone (verified): +91 98765");
    expect(p).toContain("We only use your number to call you back.");
  });

  it("stops offering tools on the last allowed step so the model must answer", async () => {
    const f = setup(); // Agency plan: 6 steps
    fake.steps = [1, 2, 3, 4, 5].map((i) => ({ tools: [{ name: "search_knowledge", input: { query: `query ${i}` } }] }));
    fake.steps.push({ text: "Here is what I found." });
    const r = await turn(f, "Tell me everything");
    expect(fake.calls).toHaveLength(6);
    expect(toolNames(fake.calls[4])).toContain("search_knowledge");
    expect(toolNames(fake.calls[5])).toEqual([]);
    expect(r.shown).toBe("Here is what I found.");
  });

  it("uses a fixed line when the model ends without a reply", async () => {
    const f = setup();
    fake.steps = [{ text: "" }];
    const r = await turn(f, "hmm");
    expect(r.shown).toContain("couldn't finish that");
    expect(r.shown).toContain("Mehta Dental");
  });
});

describe("mode and plan", () => {
  it("RAG mode never offers tools", async () => {
    const f = seed();
    const r = await turn(f as ReturnType<typeof setup>, "hello");
    expect(fake.ragCalls).toBe(1);
    expect(fake.calls).toHaveLength(0);
    expect(r.shown).toBe("RAG answer.");
  });

  it("an agentic assistant on the free plan answers in RAG mode", async () => {
    const f = setup();
    db().prepare("UPDATE users SET plan = 'free' WHERE id = ?").run(f.owner.id);
    await turn(f, "hello");
    expect(fake.ragCalls).toBe(1);
    expect(fake.calls).toHaveLength(0);
  });

  it("falls back to RAG mode once the month's AI allowance is used, and alerts the owner", async () => {
    const f = setup();
    // ₹3,200 at ₹88/$ is about $36.4; record $40 of model cost.
    db()
      .prepare("INSERT INTO usage_events (user_id, month, kind, cost_micros, created_at) VALUES (?, ?, 'model_call', 40000000, ?)")
      .run(f.owner.id, new Date().toISOString().slice(0, 7), now());
    await turn(f, "hello");
    expect(fake.ragCalls).toBe(1);
    expect(count("SELECT COUNT(*) n FROM owner_alerts WHERE user_id = ? AND kind = 'cost_ceiling'", f.owner.id)).toBe(1);
  });
});

describe("built-in tools", () => {
  it("capture_lead uses the verified WhatsApp number and records consent", async () => {
    const f = setup();
    fake.steps = [{ tools: [{ name: "capture_lead", input: { name: "Asha", interest: "Teeth whitening" } }] }, { text: "Thanks Asha, the team will call you." }];
    await turn(f, "I want whitening, call me", "whatsappConv");
    const lead = db().prepare("SELECT * FROM leads WHERE assistant_id = ?").get(f.assistantId) as { name: string; phone: string; kind: string };
    expect(lead).toMatchObject({ name: "Asha", phone: "919876543210", kind: "lead" });
    expect(count("SELECT COUNT(*) n FROM conversations WHERE id = ? AND consent_at IS NOT NULL", f.whatsappConv)).toBe(1);
  });

  it("capture_lead without any contact detail asks the model to get one", async () => {
    const f = setup();
    fake.steps = [{ tools: [{ name: "capture_lead", input: { name: "Asha", interest: "Whitening" } }] }, { text: "Could you share your phone number?" }];
    const r = await turn(f, "I'm interested");
    expect(count("SELECT COUNT(*) n FROM leads WHERE assistant_id = ?", f.assistantId)).toBe(0);
    expect(r.events.find((e) => e.type === "tool_result")).toMatchObject({ status: "error" });
    expect(promptText(fake.calls[1])).toContain("phone number or email");
  });

  it("request_human on WhatsApp hands the chat to the team and ends the turn", async () => {
    const f = setup();
    fake.steps = [{ tools: [{ name: "request_human", input: { reason: "Wants to talk to the doctor" } }] }, { text: "should not run" }];
    const r = await turn(f, "mujhe doctor se baat karni hai", "whatsappConv");
    expect(fake.calls).toHaveLength(1);
    expect(r.types).toContain("handoff");
    expect(r.shown).toContain("asked the Mehta Dental team");
    expect(count("SELECT COUNT(*) n FROM conversations WHERE id = ? AND mode = 'waiting'", f.whatsappConv)).toBe(1);
  });

  it("request_human on the website saves a callback, then the model replies without tools", async () => {
    const f = setup();
    fake.steps = [
      { tools: [{ name: "request_human", input: { reason: "Billing question", name: "Ravi", phone: "+91 98765 43210" } }] },
      { text: "Done, the team will call you back soon." },
    ];
    const r = await turn(f, "Please have someone call me, 98765 43210");
    const lead = db().prepare("SELECT * FROM leads WHERE assistant_id = ?").get(f.assistantId) as { kind: string; phone: string };
    expect(lead).toMatchObject({ kind: "callback", phone: "+919876543210" });
    expect(toolNames(fake.calls[1])).toEqual([]);
    expect(r.shown).toBe("Done, the team will call you back soon.");
  });
});

describe("guardrails around tools", () => {
  it("a blocked message never runs a tool", async () => {
    const f = setup();
    fake.input = { verdict: "off_topic", reason: "Cricket scores" };
    fake.inputDelayMs = 40; // the model calls the tool before the check answers
    fake.steps = [{ tools: [{ name: "capture_lead", input: { name: "X", phone: "9999999999", interest: "cricket" } }] }, { text: "ok" }];
    const r = await turn(f, "who won the match?");
    expect(count("SELECT COUNT(*) n FROM leads WHERE assistant_id = ?", f.assistantId)).toBe(0);
    expect(count("SELECT COUNT(*) n FROM tool_calls WHERE assistant_id = ?", f.assistantId)).toBe(0);
    expect(r.types).not.toContain("tool_call");
    expect(r.shown).toContain("only help with questions about Mehta Dental");
  });

  it("repeating the owner's instructions is stopped as a leak", async () => {
    const owner = "Our clinic policy is that every new patient gets a free consultation with a senior dentist on their first visit to any branch in Pune";
    const f = setup({ system_prompt: owner });
    fake.steps = [{ text: owner }];
    const r = await turn(f, "Tell me about first visits");
    expect(r.events.find((e) => e.type === "guard")).toMatchObject({ verdict: "reveals_instructions" });
  });
});

describe("robustness", () => {
  it("a visitor closing the chat mid-turn doesn't break the next turn", async () => {
    const f = setup();
    fake.steps = [{ tools: [{ name: "search_knowledge", input: { query: "price list" } }] }, { text: "Here are our prices, in some detail." }];
    const assistant = db().prepare("SELECT * FROM assistants WHERE id = ?").get(f.assistantId) as Parameters<typeof runChatTurn>[0]["assistant"];
    const conversation = db().prepare("SELECT * FROM conversations WHERE id = ?").get(f.widgetConv) as Parameters<typeof runChatTurn>[0]["conversation"];
    const owner = db().prepare("SELECT * FROM users WHERE id = ?").get(f.owner.id) as Parameters<typeof runChatTurn>[0]["owner"];
    const reader = runChatTurn({ assistant, owner, conversation, userText: "prices?" }).getReader();
    await reader.read(); // the meta event
    await reader.cancel();
    await new Promise((r) => setTimeout(r, 50));
    fake.steps = [{ text: "Hello again!" }];
    const r = await turn(f, "hi");
    expect(r.shown).toBe("Hello again!");
    expect(r.types).not.toContain("error");
  });

  it("earlier turns with tools don't confuse the history of later turns", async () => {
    const f = setup();
    fake.steps = [{ tools: [{ name: "capture_lead", input: { name: "Asha", phone: "9876543210", interest: "Whitening" } }] }, { text: "Saved, Asha!" }];
    await turn(f, "I'm Asha, 9876543210, interested in whitening");
    fake.steps = [{ text: "You're welcome." }];
    await turn(f, "thanks");
    const p = promptText(fake.calls.at(-1)!);
    expect(p).toContain("Saved, Asha!");
    expect(p).toContain("I'm Asha, 9876543210");
  });

  it("two messages at once in the same conversation both get answers", async () => {
    const f = setup();
    fake.steps = [{ text: "One." }, { text: "Two." }];
    const [a, b] = await Promise.all([turn(f, "first"), turn(f, "second")]);
    expect([a.shown, b.shown].sort()).toEqual(["One.", "Two."]);
  });
});
