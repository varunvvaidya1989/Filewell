import "server-only";
import { db, now, type Conversation } from "./db";
import { newId } from "./ids";

/**
 * Human hand-off for WhatsApp conversations.
 *
 *  ai       the assistant answers (default)
 *  waiting  the customer asked for a person; the assistant stays quiet until someone replies
 *  human    a person on the business side took over and replies from the inbox
 *
 * If nobody from the business has replied for HANDOFF_IDLE_MS, the next customer message
 * goes back to the assistant, so customers are never left without an answer.
 */

export const HANDOFF_IDLE_MS = 2 * 60 * 60 * 1000;
/** WhatsApp only allows free-form business replies within 24 hours of the customer's last message. */
export const REPLY_WINDOW_MS = 24 * 60 * 60 * 1000;

// Deliberately specific: "are you a human?" is a question, not a request for one.
const WANTS_HUMAN: RegExp[] = [
  /\b(talk|speak|chat)\s+(to|with)\s+(a\s+|an\s+|the\s+|some\s+|your\s+)?(real\s+|actual\s+|live\s+)?(human|person|someone|somebody|agent|staff|representative|executive|team|owner|manager|doctor)\b/i,
  /\b(want|need|get|give me|connect me|transfer me|put me through)\b.{0,20}\b(real\s+|actual\s+|live\s+)?(human|person|agent|representative|executive|staff member|someone from (the|your) team)\b/i,
  /\b(call me back|callback|call back|request a call)\b/i,
  // Hinglish: "kisi insaan se baat karni hai", "staff se baat karao"
  /\b(insaan|insan|kisi|staff|team|banda|aadmi|manager|doctor)\b.{0,20}\b(se|say)\b.{0,10}\b(baat|bat)\b/i,
  // Hindi: "किसी इंसान से बात करनी है", "स्टाफ से बात कराइए"
  /(इंसान|किसी व्यक्ति|किसी से|स्टाफ|टीम|मैनेजर|डॉक्टर).{0,15}(से)?.{0,10}बात/,
];

export const wantsHuman = (text: string) => WANTS_HUMAN.some((re) => re.test(text));

const lastBusinessActivity = (c: Conversation) => c.last_agent_at ?? c.handoff_at ?? 0;

/** True when a hand-off has gone quiet long enough that the assistant should answer again. */
export const handoffExpired = (c: Conversation, at = now()) => c.mode !== "ai" && at - lastBusinessActivity(c) > HANDOFF_IDLE_MS;

export const replyWindowOpen = (c: Pick<Conversation, "last_customer_at">, at = now()) =>
  !!c.last_customer_at && at - c.last_customer_at < REPLY_WINDOW_MS;

export function getConversation(id: string): Conversation | undefined {
  return db().prepare("SELECT * FROM conversations WHERE id = ?").get(id) as Conversation | undefined;
}

/** The customer asked for a person: pause the assistant until someone replies. */
export function startWaiting(conversationId: string) {
  db()
    .prepare("UPDATE conversations SET mode = 'waiting', handoff_at = ?, handled_by = NULL WHERE id = ? AND mode = 'ai'")
    .run(now(), conversationId);
}

export function takeOver(conversationId: string, userId: string) {
  db()
    .prepare("UPDATE conversations SET mode = 'human', handoff_at = COALESCE(handoff_at, ?), handled_by = ? WHERE id = ?")
    .run(now(), userId, conversationId);
}

export function handBack(conversationId: string) {
  db().prepare("UPDATE conversations SET mode = 'ai', handoff_at = NULL, handled_by = NULL WHERE id = ?").run(conversationId);
}

/** Every customer message updates the reply window, whoever answers it. */
export function noteCustomerMessage(conversationId: string) {
  const t = now();
  db().prepare("UPDATE conversations SET last_customer_at = ?, updated_at = ? WHERE id = ?").run(t, t, conversationId);
}

/** Stores a customer message that a person (not the assistant) will answer. */
export function saveCustomerMessage(c: Conversation, text: string) {
  const conn = db();
  conn.prepare("INSERT INTO messages (id, conversation_id, role, content, created_at) VALUES (?, ?, 'user', ?, ?)").run(newId("msg"), c.id, text, now());
  if (c.title === "New conversation") conn.prepare("UPDATE conversations SET title = ? WHERE id = ?").run(text.slice(0, 60), c.id);
  noteCustomerMessage(c.id);
}

export function saveAgentMessage(conversationId: string, authorId: string, text: string): string {
  const id = newId("msg");
  const t = now();
  const conn = db();
  conn
    .prepare("INSERT INTO messages (id, conversation_id, role, content, author_id, created_at) VALUES (?, ?, 'agent', ?, ?, ?)")
    .run(id, conversationId, text, authorId, t);
  conn.prepare("UPDATE conversations SET mode = 'human', handled_by = ?, last_agent_at = ?, updated_at = ?, handoff_at = COALESCE(handoff_at, ?) WHERE id = ?").run(
    authorId,
    t,
    t,
    t,
    conversationId,
  );
  return id;
}

/**
 * SQL condition for conversations that need a person: the customer asked for one, or a person
 * took over and the customer has written since their last reply.
 */
export const NEEDS_REPLY_SQL = `(c.mode = 'waiting' OR (c.mode = 'human' AND c.last_customer_at IS NOT NULL AND c.last_customer_at > COALESCE(c.last_agent_at, 0)))`;

export function needsReplyCount(assistantId: string): number {
  return (
    db().prepare(`SELECT COUNT(*) n FROM conversations c WHERE c.assistant_id = ? AND c.source = 'whatsapp' AND ${NEEDS_REPLY_SQL}`).get(assistantId) as {
      n: number;
    }
  ).n;
}
