import { z } from "zod";
import { route, json, authed, HttpError } from "@/lib/api";
import { requireAssistantApi } from "@/lib/access";
import { getConversation } from "@/lib/handoff";
import { sendAgentReply } from "@/lib/whatsapp";
import { rateLimit } from "@/lib/ratelimit";

export const runtime = "nodejs";

/** A person on the business side replies to the WhatsApp customer. */
export const POST = route<{ id: string }>(async (req, { id }) => {
  const user = await authed();
  const c = getConversation(id);
  if (!c) throw new HttpError(404, "Conversation not found");
  requireAssistantApi(user, c.assistant_id, "reply", "Conversation not found");
  const { text } = z.object({ text: z.string().trim().min(1, "Type a message").max(4000) }).parse(await req.json());
  if (!rateLimit(`agent-reply:${user.id}`, 30, 60_000)) throw new HttpError(429, "Too many messages — wait a minute.");
  const messageId = await sendAgentReply(c, user, text);
  return json({ ok: true, messageId }, 201);
});
