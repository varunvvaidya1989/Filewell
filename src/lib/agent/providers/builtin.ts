import "server-only";
import { z } from "zod";
import { db, now } from "@/lib/db";
import { newId } from "@/lib/ids";
import { retrieve } from "@/lib/rag";
import { startWaiting } from "@/lib/handoff";
import type { ToolMeta, ToolOutcome, ToolProvider } from "../types";

/**
 * Generic tools every agentic assistant gets. None of them changes anything outside Filewell, so
 * none needs a confirmation (docs/design/agentic-assistant.md §9, decision 3).
 */

const phone = () =>
  z
    .string()
    .trim()
    .max(20)
    .regex(/^\+?[\d\s()-]{6,20}$/, "Use a phone number with digits only")
    .meta({ title: "Phone", "x-filewell-format": "phone" });

const searchKnowledge: ToolMeta = {
  key: "builtin.search_knowledge",
  name: "search_knowledge",
  provider: "builtin",
  title: "Searching our information",
  description:
    "Search the business's knowledge base (services, prices, policies, timings, FAQs). Passages for the customer's latest message are already included with it; use this only to look up something else.",
  input: z.object({ query: z.string().trim().min(2).max(300).describe("What to look up, in a few words") }),
  kind: "read",
  risk: "low",
  confirm: false,
  needsIdentity: "none",
  timeoutMs: 10_000,
  maxResultChars: 6_000,
  maxCallsPerConversation: 30,
};

const captureLead: ToolMeta = {
  key: "builtin.capture_lead",
  name: "capture_lead",
  provider: "builtin",
  title: "Saving your details",
  description:
    "Save an interested customer's contact details for the business to follow up. Only use details the customer gave in this conversation; ask for their name and phone number first.",
  input: z.object({
    name: z.string().trim().min(1).max(80).meta({ title: "Name" }),
    phone: phone().optional(),
    email: z.email().max(120).optional().meta({ title: "Email" }),
    interest: z.string().trim().min(2).max(200).describe("What they are interested in").meta({ title: "Interested in" }),
    note: z.string().trim().max(500).optional().describe("Anything else the business should know"),
  }),
  kind: "write",
  risk: "low",
  confirm: false,
  needsIdentity: "none",
  timeoutMs: 5_000,
  maxResultChars: 500,
  maxCallsPerConversation: 3,
};

const requestHuman: ToolMeta = {
  key: "builtin.request_human",
  name: "request_human",
  provider: "builtin",
  title: "Asking the team",
  description:
    "Hand the conversation to a person at the business when the customer asks for a human, staff or the team, asks for a callback, or needs something you can't do. On WhatsApp, call it straight away without asking for a name or number: the team replies in this same chat and already has their number. On the website, ask for their phone number first so the team can call back.",
  input: z.object({
    reason: z.string().trim().min(2).max(300).describe("Why the customer needs a person, in one sentence"),
    name: z.string().trim().max(80).optional(),
    phone: phone().optional(),
  }),
  kind: "write",
  risk: "low",
  confirm: false,
  needsIdentity: "none",
  timeoutMs: 5_000,
  maxResultChars: 500,
  maxCallsPerConversation: 3,
  endsTurn: true,
};

const digits = (p: string | undefined) => (p ? p.replace(/[^\d+]/g, "").replace(/(?!^)\+/g, "") : undefined);

function saveLead(o: {
  assistantId: string;
  conversationId: string;
  kind: "lead" | "callback";
  name?: string;
  phone?: string;
  email?: string;
  interest?: string;
  note?: string;
}): string {
  const id = newId("led");
  const conn = db();
  conn
    .prepare("INSERT INTO leads (id, assistant_id, conversation_id, name, phone, email, interest, note, kind, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .run(id, o.assistantId, o.conversationId, o.name || "", o.phone || null, o.email || null, o.interest || "", o.note || "", o.kind, now());
  // Giving details after the privacy notice counts as accepting it.
  conn.prepare("UPDATE conversations SET consent_at = COALESCE(consent_at, ?) WHERE id = ?").run(now(), o.conversationId);
  return id;
}

export const builtinProvider: ToolProvider = {
  id: "builtin",
  listTools: () => [searchKnowledge, captureLead, requestHuman],

  async execute(meta, input, ctx): Promise<ToolOutcome> {
    if (meta.key === searchKnowledge.key) {
      const found = await retrieve(ctx.assistant.id, String(input.query), 5);
      if (!found.length) return { ok: true, data: { passages: [] }, text: "" };
      const passages = found.map((s, i) => ({ index: i + 1, title: s.title, content: s.content }));
      return { ok: true, data: { passages }, text: passages.map((p) => `${p.title}\n${p.content}`).join("\n\n") };
    }

    if (meta.key === captureLead.key) {
      const phoneNo = digits(input.phone as string | undefined) || ctx.identity?.phone;
      const email = input.email as string | undefined;
      if (!phoneNo && !email) return { ok: false, code: "invalid_input", message: "Ask the customer for a phone number or email first." };
      saveLead({
        assistantId: ctx.assistant.id,
        conversationId: ctx.conversation.id,
        kind: "lead",
        name: input.name as string,
        phone: phoneNo,
        email,
        interest: input.interest as string,
        note: input.note as string | undefined,
      });
      return { ok: true, data: { saved: true }, text: "" };
    }

    if (meta.key === requestHuman.key) {
      // WhatsApp: the team replies in this chat from the inbox.
      if (ctx.channel === "whatsapp") {
        startWaiting(ctx.conversation.id);
        return { ok: true, data: { handedOff: true }, text: "" };
      }
      // Website and playground: no live reply channel, so the team calls back.
      const phoneNo = digits(input.phone as string | undefined) || ctx.identity?.phone;
      if (!phoneNo)
        return { ok: false, code: "invalid_input", message: "Ask the customer for their phone number so the team can call back, then call request_human again." };
      saveLead({
        assistantId: ctx.assistant.id,
        conversationId: ctx.conversation.id,
        kind: "callback",
        name: input.name as string | undefined,
        phone: phoneNo,
        note: input.reason as string,
      });
      return { ok: true, data: { callbackRequested: true }, text: "" };
    }

    return { ok: false, code: "not_found", message: "Unknown tool" };
  },
};
