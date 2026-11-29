import { z } from "zod";
import { route, json, authed, HttpError } from "@/lib/api";
import { getOwnedAssistant } from "@/lib/assistants";
import { db } from "@/lib/db";
import { planFor } from "@/lib/plans";

const patch = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  system_prompt: z.string().trim().min(1, "System prompt can't be empty").max(20000).optional(),
  welcome_message: z.string().trim().max(500).optional(),
  brand_color: z.string().regex(/^#[0-9a-fA-F]{6}$/, "Use a hex color like #4f46e5").optional(),
  brand_name: z.string().trim().max(80).optional(),
  logo_url: z.union([z.literal(""), z.string().url("Logo must be a URL")]).optional(),
  widget_enabled: z.boolean().optional(),
  hide_branding: z.boolean().optional(),
});

export const PATCH = route<{ id: string }>(async (req, { id }) => {
  const user = await authed();
  const a = getOwnedAssistant(user, id);
  if (!a) throw new HttpError(404, "Assistant not found");
  const body = patch.parse(await req.json());
  if (body.hide_branding && !planFor(user.plan).whiteLabel) throw new HttpError(402, "Removing Filewell branding requires the Agency plan");
  const entries = Object.entries(body).filter(([, v]) => v !== undefined);
  if (entries.length) {
    const sets = entries.map(([k]) => `${k} = ?`).join(", ");
    const vals = entries.map(([, v]) => (typeof v === "boolean" ? (v ? 1 : 0) : v));
    db().prepare(`UPDATE assistants SET ${sets} WHERE id = ?`).run(...vals, id);
  }
  return json({ assistant: db().prepare("SELECT * FROM assistants WHERE id = ?").get(id) });
});

export const DELETE = route<{ id: string }>(async (_req, { id }) => {
  const user = await authed();
  const a = getOwnedAssistant(user, id);
  if (!a) throw new HttpError(404, "Assistant not found");
  db().prepare("DELETE FROM chunks WHERE assistant_id = ?").run(id);
  db().prepare("DELETE FROM assistants WHERE id = ?").run(id);
  return json({ ok: true });
});
