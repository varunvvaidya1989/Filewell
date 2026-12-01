import "server-only";
import crypto from "node:crypto";
import { db, now, type Assistant, type Conversation, type User, type WhatsAppChannel } from "./db";
import { newId } from "./ids";
import { decrypt } from "./secrets";
import { runChatTurn, type StreamEvent } from "./chat";
import { getUserById } from "./auth";
import { planFor } from "./plans";
import { rateLimit } from "./ratelimit";
import { localeFromText, resolveLocale, t } from "./i18n/widget";
import { handBack, handoffExpired, noteCustomerMessage, replyWindowOpen, saveAgentMessage, saveCustomerMessage, startWaiting, wantsHuman } from "./handoff";
import { HttpError } from "./api";
import { cardText } from "./agent/confirm-card";
import type { ConfirmCard } from "./agent/types";

/**
 * WhatsApp channel via Meta's WhatsApp Cloud API.
 * Each assistant connects its own WhatsApp Business number (its own Meta app), and gets
 * its own webhook URL: /api/whatsapp/<hook_id>. Inbound text messages are answered by the
 * same RAG + character pipeline as the website widget.
 */

const GRAPH = () => `${(process.env.WHATSAPP_GRAPH_BASE || "https://graph.facebook.com").replace(/\/$/, "")}/${process.env.WHATSAPP_GRAPH_VERSION || "v23.0"}`;
const CONVERSATION_WINDOW_MS = 24 * 60 * 60 * 1000; // matches WhatsApp's customer-service window
const MAX_TEXT = 4000; // WhatsApp's limit is 4096 characters per text message

export function channelForAssistant(assistantId: string): WhatsAppChannel | null {
  return (db().prepare("SELECT * FROM whatsapp_channels WHERE assistant_id = ?").get(assistantId) as WhatsAppChannel | undefined) || null;
}

export function channelByHook(hookId: string): WhatsAppChannel | null {
  return (db().prepare("SELECT * FROM whatsapp_channels WHERE hook_id = ?").get(hookId) as WhatsAppChannel | undefined) || null;
}

/** Meta signs webhook bodies: X-Hub-Signature-256: sha256=HMAC_SHA256(app_secret, raw body). */
export function verifySignature(channel: WhatsAppChannel, rawBody: string, header: string | null): boolean {
  const secret = decrypt(channel.app_secret_enc);
  if (!secret || !header?.startsWith("sha256=")) return false;
  const expected = crypto.createHmac("sha256", secret).update(rawBody).digest("hex");
  const got = header.slice(7);
  return expected.length === got.length && crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(got));
}

export class GraphError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

async function graph(channel: WhatsAppChannel, body: unknown) {
  const token = decrypt(channel.access_token_enc);
  if (!token) throw new GraphError(401, "Stored access token can't be decrypted. Re-enter it (was AUTH_SECRET changed?).");
  const res = await fetch(`${GRAPH()}/${encodeURIComponent(channel.phone_number_id)}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20000),
  });
  const data = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
  if (!res.ok) throw new GraphError(res.status, data.error?.message || `WhatsApp API error (${res.status})`);
  return data;
}

export async function sendText(channel: WhatsAppChannel, to: string, text: string) {
  for (const part of splitMessage(text)) {
    await graph(channel, { messaging_product: "whatsapp", recipient_type: "individual", to, type: "text", text: { preview_url: false, body: part } });
  }
}

/**
 * Interactive reply buttons (at most 3, titles ≤ 20 characters, body ≤ 1,024). Inside the 24-hour
 * customer-service window these are normal session messages and need no template.
 */
export async function sendButtons(channel: WhatsAppChannel, to: string, body: string, buttons: { id: string; title: string }[]) {
  await graph(channel, {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to,
    type: "interactive",
    interactive: {
      type: "button",
      body: { text: body.slice(0, 1024) },
      action: { buttons: buttons.slice(0, 3).map((b) => ({ type: "reply", reply: { id: b.id.slice(0, 256), title: b.title.slice(0, 20) } })) },
    },
  });
}

/** Reply-button id for a confirmation card answer: "cfm_x:yes" / "cfm_x:no". */
export const confirmButtonId = (cardId: string, decision: "yes" | "no") => `${cardId}:${decision}`;
export function parseConfirmButton(id: string | undefined): { id: string; decision: "yes" | "no" } | null {
  const m = id?.match(/^(cfm_[\w-]+):(yes|no)$/);
  return m ? { id: m[1], decision: m[2] as "yes" | "no" } : null;
}

export const markRead = (channel: WhatsAppChannel, messageId: string) =>
  graph(channel, { messaging_product: "whatsapp", status: "read", message_id: messageId }).catch(() => {});

/** Business-initiated test: the pre-approved "hello_world" template every new WhatsApp Business account has. */
export const sendHelloWorld = (channel: WhatsAppChannel, to: string) =>
  graph(channel, { messaging_product: "whatsapp", to, type: "template", template: { name: "hello_world", language: { code: "en_US" } } });

/** Convert the assistant's Markdown to WhatsApp formatting. */
export function toWhatsApp(md: string): string {
  return md
    .replace(/```[a-z]*\n?([\s\S]*?)```/g, "```$1```")
    .replace(/^#{1,6}\s+(.+)$/gm, "*$1*")
    .replace(/\*\*(.+?)\*\*/g, "*$1*")
    .replace(/__(.+?)__/g, "*$1*")
    .replace(/~~(.+?)~~/g, "~$1~")
    .replace(/!\[[^\]]*\]\(([^)]+)\)/g, "$1")
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_m, t: string, u: string) => (t === u ? u : `${t} (${u})`))
    .replace(/^\s*[-*+]\s+/gm, "• ")
    .replace(/\s?\[(\d+(?:,\s*\d+)*)\]/g, "") // citation markers read as noise on WhatsApp
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function splitMessage(text: string): string[] {
  if (text.length <= MAX_TEXT) return [text];
  const parts: string[] = [];
  let rest = text;
  while (rest.length > MAX_TEXT) {
    let cut = rest.lastIndexOf("\n\n", MAX_TEXT);
    if (cut < MAX_TEXT / 2) cut = rest.lastIndexOf(" ", MAX_TEXT);
    if (cut < MAX_TEXT / 2) cut = MAX_TEXT;
    parts.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) parts.push(rest);
  return parts;
}

/** 919876543210 → "+91 987•••210" for display in the inbox. */
export function maskNumber(wa: string | null): string {
  if (!wa) return "";
  const cc = wa.length > 10 ? `+${wa.slice(0, wa.length - 10)} ` : "";
  return `${cc}${wa.slice(-10, -7)}•••${wa.slice(-3)}`;
}

function conversationFor(assistant: Assistant, waId: string, name: string | undefined): Conversation {
  const conn = db();
  const recent = conn
    .prepare("SELECT * FROM conversations WHERE assistant_id = ? AND source = 'whatsapp' AND visitor_id = ? ORDER BY updated_at DESC LIMIT 1")
    .get(assistant.id, waId) as Conversation | undefined;
  if (recent && now() - recent.updated_at < CONVERSATION_WINDOW_MS) return recent;
  const id = newId("cnv");
  const t = now();
  conn
    .prepare("INSERT INTO conversations (id, assistant_id, source, visitor_id, title, created_at, updated_at) VALUES (?, ?, 'whatsapp', ?, ?, ?, ?)")
    .run(id, assistant.id, waId, name ? `WhatsApp · ${name}` : "New conversation", t, t);
  return conn.prepare("SELECT * FROM conversations WHERE id = ?").get(id) as Conversation;
}

/** Runs the normal chat pipeline and collects the streamed answer. */
async function collectReply(stream: ReadableStream<Uint8Array>): Promise<{ text: string; error?: string; card?: ConfirmCard }> {
  const reader = stream.getReader();
  const dec = new TextDecoder();
  let buf = "";
  let text = "";
  let error: string | undefined;
  let card: ConfirmCard | undefined;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let nl;
    while ((nl = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line) continue;
      const ev = JSON.parse(line) as StreamEvent;
      if (ev.type === "text") text += ev.text;
      // A guardrail swapped the reply; WhatsApp only sends once the turn is finished, so the
      // customer never sees the original.
      else if (ev.type === "replace") text = ev.text;
      else if (ev.type === "error") error = ev.error;
      // Agentic mode: a write waits for the customer's confirmation (tool events are not sent on WhatsApp).
      else if (ev.type === "confirm_request") card = ev.card;
    }
  }
  return { text, error, card };
}

type InboundMessage = {
  from: string;
  id: string;
  type: string;
  text?: { body?: string };
  interactive?: { button_reply?: { id?: string; title?: string }; list_reply?: { id?: string; title?: string } };
  button?: { text?: string; payload?: string };
};
type WebhookBody = {
  object?: string;
  entry?: { changes?: { field?: string; value?: { metadata?: { phone_number_id?: string }; contacts?: { wa_id?: string; profile?: { name?: string } }[]; messages?: InboundMessage[] } }[] }[];
};

/** Handle one verified webhook delivery. Never throws. */
export async function handleWebhook(channel: WhatsAppChannel, body: WebhookBody) {
  const conn = db();
  for (const entry of body.entry || [])
    for (const change of entry.changes || []) {
      const value = change.value;
      if (change.field !== "messages" || !value?.messages?.length) continue;
      if (value.metadata?.phone_number_id && value.metadata.phone_number_id !== channel.phone_number_id) continue;
      for (const msg of value.messages) {
        // Meta retries deliveries; process each message id once.
        const fresh = conn.prepare("INSERT OR IGNORE INTO whatsapp_seen (message_id, created_at) VALUES (?, ?)").run(msg.id, now()).changes > 0;
        if (!fresh) continue;
        const name = value.contacts?.find((c) => c.wa_id === msg.from)?.profile?.name;
        await handleMessage(channel, msg, name).catch((e) => {
          console.error("[whatsapp] reply failed", e);
          conn.prepare("UPDATE whatsapp_channels SET last_error = ? WHERE assistant_id = ?").run(String((e as Error).message || e).slice(0, 300), channel.assistant_id);
        });
      }
    }
  // Keep the de-duplication table small.
  conn.prepare("DELETE FROM whatsapp_seen WHERE created_at < ?").run(now() - 3 * 24 * 60 * 60 * 1000);
}

async function handleMessage(channel: WhatsAppChannel, msg: InboundMessage, name?: string) {
  const conn = db();
  const assistant = conn.prepare("SELECT * FROM assistants WHERE id = ?").get(channel.assistant_id) as Assistant | undefined;
  if (!assistant || !channel.enabled) return;
  const owner = getUserById(assistant.user_id) as User;
  conn.prepare("UPDATE whatsapp_channels SET last_inbound_at = ?, verified_at = COALESCE(verified_at, ?) WHERE assistant_id = ?").run(now(), now(), channel.assistant_id);

  void markRead(channel, msg.id);
  const text = (msg.text?.body || msg.interactive?.button_reply?.title || msg.interactive?.list_reply?.title || msg.button?.text || "").trim();
  // A fixed widget language wins; otherwise guess from the script the customer writes in.
  const locale = resolveLocale(assistant.widget_language, localeFromText(text));

  if (!planFor(owner.plan).whatsapp) {
    await sendText(channel, msg.from, t(locale, "waUnavailable"));
    return;
  }
  if (!text) {
    await sendText(channel, msg.from, t(locale, "waTextOnly", { name: assistant.character_name }));
    return;
  }
  if (!rateLimit(`wa:${channel.assistant_id}:${msg.from}`, 15, 60_000)) return;

  const conversation = conversationFor(assistant, msg.from, name);
  const customerText = text.slice(0, 4000);

  // A person is handling (or was asked to handle) this chat: store the message for them and stay quiet,
  // unless nobody from the business has replied for a while, in which case the assistant takes it back.
  if (conversation.mode !== "ai") {
    if (!handoffExpired(conversation)) {
      saveCustomerMessage(conversation, customerText);
      return;
    }
    handBack(conversation.id);
    conversation.mode = "ai";
  }
  noteCustomerMessage(conversation.id);

  // "Can I talk to a person?" (fixed phrases; the guardrail model also detects this in any language).
  if (wantsHuman(customerText)) {
    saveCustomerMessage(conversation, customerText);
    startWaiting(conversation.id);
    const ack = t(locale, "handoffAck", { brand: assistant.brand_name || assistant.name });
    conn.prepare("INSERT INTO messages (id, conversation_id, role, content, created_at) VALUES (?, ?, 'assistant', ?, ?)").run(newId("msg"), conversation.id, ack, now());
    await sendText(channel, msg.from, ack);
    return;
  }

  // A tap on a confirmation card's button (agentic mode) is a structured answer, not free text.
  const confirm = parseConfirmButton(msg.interactive?.button_reply?.id);
  const { text: answer, error, card } = await collectReply(runChatTurn({ assistant, owner, conversation, userText: customerText, locale, action: { confirm } }));
  const reply = error && !answer ? t(locale, "cantAnswerNow") : toWhatsApp(answer);
  if (reply) await sendText(channel, msg.from, reply);
  if (card)
    await sendButtons(
      channel,
      msg.from,
      toWhatsApp(cardText(card)),
      card.actions.map((a) => ({ id: confirmButtonId(card.id, a.id), title: a.label })),
    ).catch(async (e) => {
      // Buttons failed (e.g. the 24-hour window closed): send the card as text; "yes" / "no" still works.
      console.error("[whatsapp] buttons", e);
      await sendText(channel, msg.from, `${toWhatsApp(cardText(card))}\n\n${t(locale, "confirmReply")}`);
    });
  conn.prepare("UPDATE whatsapp_channels SET last_error = NULL WHERE assistant_id = ?").run(channel.assistant_id);
}

/**
 * A person on the business side replies to a WhatsApp customer from the inbox.
 * Taking over is implicit: the assistant stays quiet in this chat until it's handed back.
 */
export async function sendAgentReply(conversation: Conversation, author: User, text: string): Promise<string> {
  if (conversation.source !== "whatsapp" || !conversation.visitor_id) throw new HttpError(400, "Replies can only be sent in WhatsApp conversations.");
  if (!replyWindowOpen(conversation))
    throw new HttpError(409, "WhatsApp only allows replies within 24 hours of the customer's last message. Wait for them to write again.");
  const channel = channelForAssistant(conversation.assistant_id);
  if (!channel || !channel.enabled) throw new HttpError(409, "WhatsApp isn't connected for this assistant.");
  try {
    await sendText(channel, conversation.visitor_id, text);
  } catch (e) {
    if (e instanceof GraphError) throw new HttpError(502, `WhatsApp didn't accept the message: ${e.message}`);
    throw e;
  }
  return saveAgentMessage(conversation.id, author.id, text);
}
