import { z } from "zod";
import { route, json, authed } from "@/lib/api";
import { db, now } from "@/lib/db";
import { newId } from "@/lib/ids";

const promptSchema = z.object({
  title: z.string().trim().min(1, "Title is required").max(120),
  content: z.string().trim().min(1, "Prompt can't be empty").max(8000),
});

export const GET = route(async () => {
  const user = await authed();
  return json({ prompts: db().prepare("SELECT * FROM prompts WHERE user_id = ? ORDER BY created_at DESC").all(user.id) });
});

export const POST = route(async (req) => {
  const user = await authed();
  const body = promptSchema.parse(await req.json());
  const id = newId("prm");
  db().prepare("INSERT INTO prompts (id, user_id, title, content, created_at) VALUES (?, ?, ?, ?, ?)").run(id, user.id, body.title, body.content, now());
  return json({ prompt: db().prepare("SELECT * FROM prompts WHERE id = ?").get(id) }, 201);
});
