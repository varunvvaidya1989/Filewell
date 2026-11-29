import { route, json, authed, HttpError } from "@/lib/api";
import { getOwnedAssistant } from "@/lib/assistants";
import { db } from "@/lib/db";

export const GET = route<{ id: string }>(async (req, { id }) => {
  const user = await authed();
  if (!getOwnedAssistant(user, id)) throw new HttpError(404, "Assistant not found");
  const source = new URL(req.url).searchParams.get("source") || "app";
  const rows = db()
    .prepare(
      `SELECT c.*, (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id) AS message_count
       FROM conversations c WHERE c.assistant_id = ? AND (? = 'all' OR c.source = ?) ORDER BY c.updated_at DESC LIMIT 200`,
    )
    .all(id, source, source);
  return json({ conversations: rows });
});
