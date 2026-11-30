import { z } from "zod";
import { route, json, authed, HttpError } from "@/lib/api";
import { requireAssistantApi, type Permission } from "@/lib/access";
import { db, type Conversation } from "@/lib/db";

/**
 * Playground chats ("app") belong to whoever tests the knowledge base.
 * Customer chats (widget, WhatsApp) need inbox access to read and `manage` to rename or delete.
 */
async function load(id: string, action: "read" | "change") {
  const user = await authed();
  const c = db().prepare("SELECT * FROM conversations WHERE id = ?").get(id) as Conversation | undefined;
  if (!c) throw new HttpError(404, "Conversation not found");
  const need: Permission = c.source === "app" ? "knowledge" : action === "read" ? "inbox" : "manage";
  requireAssistantApi(user, c.assistant_id, need, "Conversation not found");
  return c;
}

export const GET = route<{ id: string }>(async (_req, { id }) => {
  const conversation = await load(id, "read");
  const messages = db().prepare("SELECT * FROM messages WHERE conversation_id = ? ORDER BY created_at ASC").all(id);
  return json({ conversation, messages });
});

export const PATCH = route<{ id: string }>(async (req, { id }) => {
  await load(id, "change");
  const { title } = z.object({ title: z.string().trim().min(1).max(120) }).parse(await req.json());
  db().prepare("UPDATE conversations SET title = ? WHERE id = ?").run(title, id);
  return json({ ok: true });
});

export const DELETE = route<{ id: string }>(async (_req, { id }) => {
  await load(id, "change");
  db().prepare("DELETE FROM conversations WHERE id = ?").run(id);
  return json({ ok: true });
});
