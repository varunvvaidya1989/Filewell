import { z } from "zod";
import { route, HttpError } from "@/lib/api";
import { getAssistantByPublicKey } from "@/lib/assistants";
import { getOrCreateConversation, runChatTurn, ndjsonHeaders } from "@/lib/chat";
import { getUserById } from "@/lib/auth";
import { rateLimit, clientIp } from "@/lib/ratelimit";
import { assertCanSendMessage } from "@/lib/usage";

export const runtime = "nodejs";
export const maxDuration = 300;

const schema = z.object({
  conversationId: z.string().nullish(),
  visitorId: z.string().min(8).max(64),
  message: z.string().trim().min(1).max(4000),
});

export const POST = route<{ key: string }>(async (req, { key }) => {
  const assistant = getAssistantByPublicKey(key);
  if (!assistant || !assistant.widget_enabled) throw new HttpError(404, "This assistant is not available");
  if (!rateLimit(`widget:${clientIp(req)}`, 20, 60_000)) throw new HttpError(429, "Too many messages — please wait a minute.");
  const body = schema.parse(await req.json());
  const owner = getUserById(assistant.user_id)!;
  try {
    assertCanSendMessage(owner);
  } catch {
    throw new HttpError(503, "This assistant is temporarily unavailable. Please try again later.");
  }
  const conversation = getOrCreateConversation({
    assistant,
    conversationId: body.conversationId,
    source: "widget",
    visitorId: body.visitorId,
  });
  return new Response(runChatTurn({ assistant, owner, conversation, userText: body.message }), { headers: ndjsonHeaders });
});
