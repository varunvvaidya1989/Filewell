import { z } from "zod";
import { route, authed, HttpError } from "@/lib/api";
import { requireAssistantApi } from "@/lib/access";
import { getOrCreateConversation, runChatTurn, ndjsonHeaders } from "@/lib/chat";
import { getUserById } from "@/lib/auth";
import { assertCanSendMessage } from "@/lib/usage";

export const runtime = "nodejs";
export const maxDuration = 300;

const schema = z.object({ conversationId: z.string().nullish(), message: z.string().trim().min(1).max(8000) });

export const POST = route<{ id: string }>(async (req, { id }) => {
  const user = await authed();
  const { assistant } = requireAssistantApi(user, id, "knowledge");
  const body = schema.parse(await req.json());
  const owner = getUserById(assistant.user_id)!;
  assertCanSendMessage(owner);
  const conversation = getOrCreateConversation({ assistant, conversationId: body.conversationId, source: "app", userId: user.id });
  return new Response(runChatTurn({ assistant, owner, conversation, userText: body.message }), { headers: ndjsonHeaders });
});
