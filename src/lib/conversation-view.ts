import "server-only";
import { db, type Conversation, type Message, type User } from "./db";
import { can, checkAssistant } from "./access";
import { NEEDS_REPLY_SQL, replyWindowOpen } from "./handoff";

export type MessageView = Message & { author_name: string | null };

/** Messages with the name of the team member who wrote each human reply. */
export function conversationMessages(conversationId: string): MessageView[] {
  return db()
    .prepare(
      `SELECT m.*, COALESCE(NULLIF(u.name, ''), u.email) AS author_name FROM messages m LEFT JOIN users u ON u.id = m.author_id
       WHERE m.conversation_id = ? ORDER BY m.created_at ASC, m.rowid ASC`,
    )
    .all(conversationId) as MessageView[];
}

export type HandoffState = {
  mode: Conversation["mode"];
  handledBy: string | null;
  needsReply: boolean;
  /** WhatsApp's 24-hour customer-service window is open. */
  windowOpen: boolean;
  /** The signed-in user may take over and reply. */
  canReply: boolean;
};

export function handoffState(c: Conversation, user: User): HandoffState | null {
  if (c.source !== "whatsapp") return null;
  const access = checkAssistant(user, c.assistant_id);
  const handler = c.handled_by ? (db().prepare("SELECT COALESCE(NULLIF(name, ''), email) AS n FROM users WHERE id = ?").get(c.handled_by) as { n: string } | undefined) : undefined;
  const needs = db().prepare(`SELECT 1 FROM conversations c WHERE c.id = ? AND ${NEEDS_REPLY_SQL}`).get(c.id);
  return {
    mode: c.mode,
    handledBy: handler?.n ?? null,
    needsReply: !!needs,
    windowOpen: replyWindowOpen(c),
    canReply: access.ok && can(access.ctx, "reply"),
  };
}
