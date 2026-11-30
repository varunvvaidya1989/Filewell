import { route, json, HttpError } from "@/lib/api";
import { getAssistantByPublicKey } from "@/lib/assistants";
import { db } from "@/lib/db";

/**
 * A visitor's earlier chats with this assistant (website widget and share-link app).
 * The visitor id is a random value kept on the visitor's device, so only that device can list them.
 */
export const GET = route<{ key: string }>(async (req, { key }) => {
  const assistant = getAssistantByPublicKey(key);
  if (!assistant || !assistant.widget_enabled) throw new HttpError(404, "Not found");
  const visitorId = new URL(req.url).searchParams.get("visitorId") || "";
  if (visitorId.length < 8 || visitorId.length > 64) return json({ conversations: [] });
  const conversations = db()
    .prepare(
      `SELECT c.id, c.title, c.updated_at FROM conversations c
       WHERE c.assistant_id = ? AND c.source = 'widget' AND c.visitor_id = ?
         AND EXISTS (SELECT 1 FROM messages m WHERE m.conversation_id = c.id)
       ORDER BY c.updated_at DESC LIMIT 50`,
    )
    .all(assistant.id, visitorId);
  return json({ conversations });
});
