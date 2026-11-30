import { route, json, HttpError } from "@/lib/api";
import { getAssistantByPublicKey } from "@/lib/assistants";
import { db, type Conversation } from "@/lib/db";

export const GET = route<{ key: string }>(async (req, { key }) => {
  const assistant = getAssistantByPublicKey(key);
  if (!assistant || !assistant.widget_enabled) throw new HttpError(404, "Not found");
  const sp = new URL(req.url).searchParams;
  const c = db()
    .prepare("SELECT * FROM conversations WHERE id = ? AND assistant_id = ? AND visitor_id = ?")
    .get(sp.get("conversationId"), assistant.id, sp.get("visitorId")) as Conversation | undefined;
  if (!c) return json({ messages: [] });
  const messages = db()
    .prepare("SELECT id, role, content, sources, created_at FROM messages WHERE conversation_id = ? ORDER BY created_at ASC, rowid ASC")
    .all(c.id);
  return json({ messages });
});
