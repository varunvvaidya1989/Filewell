import { route, json, authed } from "@/lib/api";
import { can, requireAssistantApi } from "@/lib/access";
import { db } from "@/lib/db";

export const GET = route<{ id: string }>(async (req, { id }) => {
  const user = await authed();
  const source = new URL(req.url).searchParams.get("source") || "app";
  // Playground chats need playground access; customer chats need inbox access.
  const { ctx } = requireAssistantApi(user, id, source === "app" ? "knowledge" : "inbox");
  const includePlayground = can(ctx, "knowledge");
  const rows = db()
    .prepare(
      `SELECT c.*, (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id) AS message_count
       FROM conversations c WHERE c.assistant_id = ? AND (? = 'all' OR c.source = ?) AND (? = 1 OR c.source != 'app')
       ORDER BY c.updated_at DESC LIMIT 200`,
    )
    .all(id, source, source, includePlayground ? 1 : 0);
  return json({ conversations: rows });
});
