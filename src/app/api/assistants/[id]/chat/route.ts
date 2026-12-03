import { z } from "zod";
import { route, authed, HttpError } from "@/lib/api";
import { requireAssistantApi } from "@/lib/access";
import { getOrCreateConversation, runChatTurn, ndjsonHeaders } from "@/lib/chat";
import { getUserById } from "@/lib/auth";
import { assertCanSendMessage } from "@/lib/usage";

export const runtime = "nodejs";
export const maxDuration = 300;

// confirm: the tester tapped a button on a confirmation card (agentic mode).
const schema = z.object({
  conversationId: z.string().nullish(),
  message: z.string().trim().min(1).max(8000),
  confirm: z.object({ id: z.string().regex(/^cfm_[\w-]{1,64}$/), decision: z.enum(["yes", "no"]) }).nullish(),
});

export const POST = route<{ id: string }>(async (req, { id }) => {
  const user = await authed();
  const { assistant } = requireAssistantApi(user, id, "knowledge");
  const body = schema.parse(await req.json());
  const owner = getUserById(assistant.user_id)!;
  assertCanSendMessage(owner);
  const conversation = getOrCreateConversation({ assistant, conversationId: body.conversationId, source: "app", userId: user.id });
  return new Response(runChatTurn({ assistant, owner, conversation, userText: body.message, action: { confirm: body.confirm } }), { headers: ndjsonHeaders });
});
