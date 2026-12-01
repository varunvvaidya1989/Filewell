/**
 * Helpers for agent tests: a scripted model (each step either calls tools or writes text) and a
 * function that runs one chat turn and collects what the customer saw and what was stored.
 */
import { simulateReadableStream } from "ai";
import { db, type Assistant, type Conversation, type User } from "@/lib/db";
import type { runChatTurn as RunChatTurn, TurnAction } from "@/lib/chat";
import type { Locale } from "@/lib/i18n/widget";

export type Step = { text?: string; tools?: { name: string; input: unknown }[] };

const usage = { inputTokens: { total: 1000, noCache: 400, cacheRead: 600, cacheWrite: 0 }, outputTokens: { total: 50, text: 40, reasoning: 10 } };

let callSeq = 0;
/** Language-model stream chunks for one scripted step. */
export function chunksFor(step: Step): unknown[] {
  if (step.tools?.length)
    return [
      ...step.tools.map((t) => ({ type: "tool-call", toolCallId: `call_${++callSeq}`, toolName: t.name, input: JSON.stringify(t.input) })),
      { type: "finish", finishReason: { unified: "tool-calls", raw: undefined }, usage },
    ];
  const text = step.text ?? "";
  return [
    { type: "text-start", id: "t1" },
    ...(text.match(/\S+\s*/g) || [text]).map((delta) => ({ type: "text-delta", id: "t1", delta })),
    { type: "text-end", id: "t1" },
    { type: "finish", finishReason: { unified: "stop", raw: undefined }, usage },
  ];
}

export const streamOf = (step: Step) => ({ stream: simulateReadableStream({ chunks: chunksFor(step) as never[], chunkDelayInMs: 1 }) });

/** Tool names offered to the model in one call (empty when activeTools was []). */
export const toolNames = (callOptions: { tools?: { name: string }[] }) => (callOptions.tools || []).map((t) => t.name);

/** All prompt text of one model call, for checking what the model was given. */
export const promptText = (callOptions: { prompt?: unknown }) => JSON.stringify(callOptions.prompt ?? "");

export type Ev = { type: string; [k: string]: unknown };

export async function runTurn(
  run: typeof RunChatTurn,
  o: { assistantId: string; ownerId: string; conversationId: string; text: string; action?: TurnAction; locale?: Locale },
) {
  const assistant = db().prepare("SELECT * FROM assistants WHERE id = ?").get(o.assistantId) as Assistant;
  const conversation = db().prepare("SELECT * FROM conversations WHERE id = ?").get(o.conversationId) as Conversation;
  const owner = db().prepare("SELECT * FROM users WHERE id = ?").get(o.ownerId) as User;
  const raw = await new Response(run({ assistant, owner, conversation, userText: o.text, locale: o.locale || "en", action: o.action })).text();
  const events = raw.trim().split("\n").filter(Boolean).map((l) => JSON.parse(l) as Ev);
  const shown = events.reduce((acc, e) => (e.type === "replace" ? String(e.text) : e.type === "text" ? acc + String(e.text) : acc), "");
  const last = db()
    .prepare("SELECT * FROM messages WHERE conversation_id = ? AND role = 'assistant' ORDER BY created_at DESC, rowid DESC LIMIT 1")
    .get(o.conversationId) as { content: string; tools: string | null; steps: number; guardrail: string | null } | undefined;
  return { events, shown, types: events.map((e) => e.type), last };
}

/** Makes an assistant agentic and gives the WhatsApp conversation a verified number. */
export function makeAgentic(f: { assistantId: string; whatsappConv: string }, extra: Record<string, unknown> = {}) {
  const sets = { mode: "agentic", brand_name: "Mehta Dental", ...extra };
  db()
    .prepare(`UPDATE assistants SET ${Object.keys(sets).map((k) => `${k} = ?`).join(", ")} WHERE id = ?`)
    .run(...Object.values(sets), f.assistantId);
  db()
    .prepare("UPDATE conversations SET visitor_id = '919876543210', verified_phone = '919876543210', verified_via = 'whatsapp' WHERE id = ?")
    .run(f.whatsappConv);
}
