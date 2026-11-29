import { z } from "zod";
import { route, json, authed, HttpError } from "@/lib/api";
import { db } from "@/lib/db";

const schema = z.object({ title: z.string().trim().min(1).max(120), content: z.string().trim().min(1).max(8000) });

export const PATCH = route<{ id: string }>(async (req, { id }) => {
  const user = await authed();
  const body = schema.parse(await req.json());
  const r = db().prepare("UPDATE prompts SET title = ?, content = ? WHERE id = ? AND user_id = ?").run(body.title, body.content, id, user.id);
  if (!r.changes) throw new HttpError(404, "Prompt not found");
  return json({ ok: true });
});

export const DELETE = route<{ id: string }>(async (_req, { id }) => {
  const user = await authed();
  db().prepare("DELETE FROM prompts WHERE id = ? AND user_id = ?").run(id, user.id);
  return json({ ok: true });
});
