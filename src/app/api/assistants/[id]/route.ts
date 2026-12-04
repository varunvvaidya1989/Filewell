import { z } from "zod";
import { route, json, authed, HttpError } from "@/lib/api";
import { characterNamesTaken } from "@/lib/assistants";
import { requireAssistantApi } from "@/lib/access";
import { PERSONALITIES } from "@/lib/character";
import { db } from "@/lib/db";
import { planFor } from "@/lib/plans";
import { getUserById } from "@/lib/auth";
import { LOCALES, TRANSLATED_LOCALES } from "@/lib/i18n/widget";
import { CONSENT_MAX, PLAYBOOK_MAX, PLAYBOOK_TEMPLATE_IDS } from "@/lib/playbook";
import { parseTheme, themeSchema } from "@/lib/widget-theme";
import { LogoError, logoFromDataUri, saveLogo } from "@/lib/brand-logo";

const patch = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  system_prompt: z.string().trim().min(1, "System prompt can't be empty").max(20000).optional(),
  welcome_message: z.string().trim().max(500).optional(),
  brand_color: z.string().regex(/^#[0-9a-fA-F]{6}$/, "Use a hex color like #4f46e5").optional(),
  brand_name: z.string().trim().max(80).optional(),
  logo_url: z.union([z.literal(""), z.string().url("Logo must be a URL")]).optional(),
  widget_enabled: z.boolean().optional(),
  hide_branding: z.boolean().optional(),
  guardrails: z.boolean().optional(),
  character_name: z.string().trim().min(1, "Give the character a name").max(40).optional(),
  character_role: z.string().trim().max(60).optional(),
  personality: z.enum(Object.keys(PERSONALITIES) as [string, ...string[]]).optional(),
  avatar_seed: z.string().trim().min(1).max(40).regex(/^[\w-]+$/).optional(),
  widget_language: z.enum(["auto", ...LOCALES]).optional(),
  welcome_translations: z.partialRecord(z.enum(TRANSLATED_LOCALES), z.string().trim().max(500)).optional(),
  // Widget look. The logo hash inside the theme is set here from brand_logo, never by the client.
  widget_theme: themeSchema.omit({ logo: true }).partial().optional(),
  /** Company logo as a data: URI (upload or website import); "" removes it. */
  brand_logo: z.string().max(400_000, "The logo is too large").optional(),
  // Agentic mode (Growth and Agency).
  mode: z.enum(["rag", "agentic"]).optional(),
  playbook: z.string().trim().max(PLAYBOOK_MAX, `Keep the playbook under ${PLAYBOOK_MAX} characters`).optional(),
  playbook_template: z.enum(PLAYBOOK_TEMPLATE_IDS).nullable().optional(),
  agent_model: z.enum(["standard", "advanced"]).optional(),
  consent_text: z.string().trim().max(CONSENT_MAX).optional(),
  timezone: z
    .string()
    .trim()
    .max(64)
    .refine((tz) => {
      try {
        new Intl.DateTimeFormat("en", { timeZone: tz });
        return true;
      } catch {
        return false;
      }
    }, "Unknown time zone")
    .optional(),
});

export const PATCH = route<{ id: string }>(async (req, { id }) => {
  const user = await authed();
  const { assistant: a } = requireAssistantApi(user, id, "manage");
  const body = patch.parse(await req.json());
  if (body.character_name && characterNamesTaken(a.user_id, a.id).some((n) => n.toLowerCase() === body.character_name!.toLowerCase()))
    throw new HttpError(409, `Another of your assistants is already called "${body.character_name}". Character names must be unique.`);
  const ownerPlan = planFor(getUserById(a.user_id)?.plan);
  if (body.hide_branding && !ownerPlan.whiteLabel) throw new HttpError(402, "Removing HelpHai branding requires the Agency plan");
  if (body.mode === "agentic" && !ownerPlan.agentic) throw new HttpError(402, "Actions (agentic mode) need the Growth or Agency plan");
  if (body.agent_model === "advanced" && !ownerPlan.advancedModel) throw new HttpError(402, "The advanced model needs the Agency plan");
  // A changed welcome message makes its translations stale, so clear them unless new ones are sent.
  const { widget_theme: themeChanges, brand_logo: logoInput, ...rest } = body;
  const changes: Record<string, unknown> = { ...rest };
  if (themeChanges !== undefined || logoInput !== undefined) {
    let logo = null;
    try {
      logo = logoInput ? logoFromDataUri(logoInput) : null;
    } catch (e) {
      if (e instanceof LogoError) throw new HttpError(400, e.message);
      throw e;
    }
    const theme = { ...parseTheme(a.widget_theme), ...themeChanges };
    if (logoInput !== undefined) theme.logo = saveLogo(a.id, logo);
    changes.widget_theme = JSON.stringify(theme);
  }
  if (body.welcome_message !== undefined && body.welcome_message !== a.welcome_message && body.welcome_translations === undefined)
    changes.welcome_translations = {};

  // Renaming the character also renames it in the welcome message and its translations
  // ("Hi, I'm Leo!" → "Hi, I'm Asha!"), unless the welcome message is being edited in the same save.
  const newName = body.character_name?.trim();
  if (newName && a.character_name && newName !== a.character_name && (body.welcome_message === undefined || body.welcome_message === a.welcome_message)) {
    const escaped = a.character_name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, "gu");
    changes.welcome_message = a.welcome_message.replace(re, newName);
    if (body.welcome_translations === undefined) {
      let current: Record<string, string> = {};
      try {
        current = JSON.parse(a.welcome_translations || "{}");
      } catch {}
      changes.welcome_translations = Object.fromEntries(Object.entries(current).map(([l, text]) => [l, String(text).replace(re, newName)]));
    }
  }
  if (changes.welcome_translations !== undefined) changes.welcome_translations = JSON.stringify(changes.welcome_translations);
  const entries = Object.entries(changes).filter(([, v]) => v !== undefined);
  if (entries.length) {
    const sets = entries.map(([k]) => `${k} = ?`).join(", ");
    const vals = entries.map(([, v]) => (typeof v === "boolean" ? (v ? 1 : 0) : v));
    db().prepare(`UPDATE assistants SET ${sets} WHERE id = ?`).run(...vals, id);
  }
  return json({ assistant: db().prepare("SELECT * FROM assistants WHERE id = ?").get(id) });
});

export const DELETE = route<{ id: string }>(async (_req, { id }) => {
  const user = await authed();
  const { assistant: a } = requireAssistantApi(user, id, "manage");
  db().prepare("DELETE FROM chunks WHERE assistant_id = ?").run(id);
  db().prepare("DELETE FROM assistants WHERE id = ?").run(id);
  return json({ ok: true });
});
