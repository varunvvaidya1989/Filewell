import { z } from "zod";
import { route, json, authed, HttpError } from "@/lib/api";
import { getOwnedAssistant } from "@/lib/assistants";
import { db, type Conversation } from "@/lib/db";

async function load(id: string) {
  const user = await authed();
  const c = db().prepare("SELECT * FROM conversations WHERE id = ?").get(id) as Conversation | undefined;
  if (!c || !getOwnedAssistant(user, c.assistant_id)) throw new HttpError(404, "Conversation not found");
  return c;
}

export const GET = route<{ id: string }>(async (_req, { id }) => {
  const conversation = await load(id);
  const messages = db().prepare("SELECT * FROM messages WHERE conversation_id = ? ORDER BY created_at ASC").all(id);
  return json({ conversation, messages });
});

export const PATCH = route<{ id: string }>(async (req, { id }) => {
  await load(id);
  const { title } = z.object({ title: z.string().trim().min(1).max(120) }).parse(await req.json());
  db().prepare("UPDATE conversations SET title = ? WHERE id = ?").run(title, id);
  return json({ ok: true });
});

export const DELETE = route<{ id: string }>(async (_req, { id }) => {
  await load(id);
  db().prepare("DELETE FROM conversations WHERE id = ?").run(id);
  return json({ ok: true });
});
