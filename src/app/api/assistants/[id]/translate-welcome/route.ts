import { route, json, authed, HttpError } from "@/lib/api";
import { requireAssistantApi } from "@/lib/access";
import { db } from "@/lib/db";
import { llmConfigured } from "@/lib/llm";
import { rateLimit } from "@/lib/ratelimit";
import { translateWelcome } from "@/lib/translate";

export const runtime = "nodejs";
export const maxDuration = 120;

/** Translates the welcome message into every widget language and saves the result. */
export const POST = route<{ id: string }>(async (_req, { id }) => {
  const user = await authed();
  const { assistant: a } = requireAssistantApi(user, id, "manage");
  if (!llmConfigured()) throw new HttpError(400, "Translation needs AI_GATEWAY_API_KEY. You can still type translations yourself.");
  if (!a.welcome_message.trim()) throw new HttpError(400, "Write a welcome message first.");
  if (!rateLimit(`translate:${id}`, 5, 10 * 60_000)) throw new HttpError(429, "Too many translations — try again in a few minutes.");
  let translations: Record<string, string>;
  try {
    translations = await translateWelcome(a.welcome_message, { brand: a.brand_name || a.name, character: a.character_name });
  } catch (e) {
    console.error("[translate]", e);
    throw new HttpError(502, "The AI couldn't translate right now. Please try again.");
  }
  db().prepare("UPDATE assistants SET welcome_translations = ? WHERE id = ?").run(JSON.stringify(translations), id);
  return json({ translations });
});
