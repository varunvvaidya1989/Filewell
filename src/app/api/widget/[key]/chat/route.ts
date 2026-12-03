import { z } from "zod";
import { route, HttpError } from "@/lib/api";
import { getAssistantByPublicKey } from "@/lib/assistants";
import { getOrCreateConversation, runChatTurn, ndjsonHeaders } from "@/lib/chat";
import { getUserById } from "@/lib/auth";
import { rateLimit, clientIp } from "@/lib/ratelimit";
import { assertCanSendMessage } from "@/lib/usage";
import { isLocale, t, type Locale } from "@/lib/i18n/widget";

export const runtime = "nodejs";
export const maxDuration = 300;

const schema = z.object({
  conversationId: z.string().nullish(),
  visitorId: z.string().min(8).max(64),
  message: z.string().trim().min(1).max(4000),
  // The visitor tapped a button on a confirmation card (agentic mode).
  confirm: z.object({ id: z.string().regex(/^cfm_[\w-]{1,64}$/), decision: z.enum(["yes", "no"]) }).nullish(),
});

export const POST = route<{ key: string }>(async (req, { key }) => {
  // The widget sends the language it resolved for the visitor (?lang=hi).
  const lang = new URL(req.url).searchParams.get("lang");
  const locale: Locale = isLocale(lang) ? lang : "en";
  const assistant = getAssistantByPublicKey(key);
  if (!assistant || !assistant.widget_enabled) throw new HttpError(404, t(locale, "unavailable"));
  if (!rateLimit(`widget:${clientIp(req)}`, 20, 60_000)) throw new HttpError(429, t(locale, "tooMany"));
  const body = schema.parse(await req.json());
  const owner = getUserById(assistant.user_id)!;
  try {
    assertCanSendMessage(owner);
  } catch {
    throw new HttpError(503, t(locale, "tempUnavailable"));
  }
  const conversation = getOrCreateConversation({
    assistant,
    conversationId: body.conversationId,
    source: "widget",
    visitorId: body.visitorId,
  });
  return new Response(runChatTurn({ assistant, owner, conversation, userText: body.message, locale, action: { confirm: body.confirm } }), { headers: ndjsonHeaders });
});
