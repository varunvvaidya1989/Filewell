import crypto from "node:crypto";
import { z } from "zod";
import { route, json, authed, HttpError } from "@/lib/api";
import { getOwnedAssistant } from "@/lib/assistants";
import { db, now } from "@/lib/db";
import { encrypt } from "@/lib/secrets";
import { channelForAssistant } from "@/lib/whatsapp";
import { planFor } from "@/lib/plans";
import { getUserById } from "@/lib/auth";

async function owned(id: string) {
  const user = await authed();
  const a = getOwnedAssistant(user, id);
  if (!a) throw new HttpError(404, "Assistant not found");
  return a;
}

const save = z.object({
  phone_number_id: z.string().trim().regex(/^\d{6,30}$/, "Phone number ID is the long number from WhatsApp → API Setup, not the phone number"),
  display_number: z.string().trim().max(20).regex(/^\+?[\d\s-]*$/, "Use digits only, e.g. +91 98765 43210").optional().default(""),
  access_token: z.string().trim().min(20, "Paste the access token").max(2000).optional(),
  app_secret: z.string().trim().regex(/^[a-f0-9]{32}$/i, "App secret is 32 hex characters (App settings → Basic)").optional(),
});

// Create or update the channel. Secrets are optional on update (blank = keep current).
export const PUT = route<{ id: string }>(async (req, { id }) => {
  const a = await owned(id);
  if (!planFor(getUserById(a.user_id)?.plan).whatsapp) throw new HttpError(402, "WhatsApp is available on the Growth and Agency plans.");
  const body = save.parse(await req.json());
  const existing = channelForAssistant(id);
  if (!existing && (!body.access_token || !body.app_secret)) throw new HttpError(400, "Access token and app secret are required to connect");
  const conn = db();
  if (existing) {
    conn
      .prepare(
        `UPDATE whatsapp_channels SET phone_number_id = ?, display_number = ?,
           access_token_enc = COALESCE(?, access_token_enc), app_secret_enc = COALESCE(?, app_secret_enc), last_error = NULL
         WHERE assistant_id = ?`,
      )
      .run(
        body.phone_number_id,
        body.display_number,
        body.access_token ? encrypt(body.access_token) : null,
        body.app_secret ? encrypt(body.app_secret) : null,
        id,
      );
  } else {
    conn
      .prepare(
        `INSERT INTO whatsapp_channels (assistant_id, hook_id, phone_number_id, display_number, access_token_enc, app_secret_enc, verify_token, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        crypto.randomBytes(12).toString("base64url"),
        body.phone_number_id,
        body.display_number,
        encrypt(body.access_token!),
        encrypt(body.app_secret!),
        crypto.randomBytes(18).toString("base64url"),
        now(),
      );
  }
  return json({ ok: true });
});

export const PATCH = route<{ id: string }>(async (req, { id }) => {
  await owned(id);
  const { enabled } = z.object({ enabled: z.boolean() }).parse(await req.json());
  db().prepare("UPDATE whatsapp_channels SET enabled = ? WHERE assistant_id = ?").run(enabled ? 1 : 0, id);
  return json({ ok: true });
});

export const DELETE = route<{ id: string }>(async (_req, { id }) => {
  await owned(id);
  db().prepare("DELETE FROM whatsapp_channels WHERE assistant_id = ?").run(id);
  return json({ ok: true });
});
