import { z } from "zod";
import { route, json, authed, HttpError } from "@/lib/api";
import { requireAssistantApi, type Permission } from "@/lib/access";
import { db, type Conversation, type User } from "@/lib/db";
import { conversationMessages, handoffState } from "@/lib/conversation-view";

/**
 * Playground chats ("app") belong to whoever tests the knowledge base.
 * Customer chats (widget, WhatsApp) need inbox access to read and `manage` to rename or delete.
 */
async function load(id: string, action: "read" | "change"): Promise<{ c: Conversation; user: User }> {
  const user = await authed();
  const c = db().prepare("SELECT * FROM conversations WHERE id = ?").get(id) as Conversation | undefined;
  if (!c) throw new HttpError(404, "Conversation not found");
  const need: Permission = c.source === "app" ? "knowledge" : action === "read" ? "inbox" : "manage";
  requireAssistantApi(user, c.assistant_id, need, "Conversation not found");
  return { c, user };
}

export const GET = route<{ id: string }>(async (_req, { id }) => {
  const { c, user } = await load(id, "read");
  return json({ conversation: c, messages: conversationMessages(id), handoff: handoffState(c, user) });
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
