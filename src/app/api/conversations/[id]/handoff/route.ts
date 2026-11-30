import { z } from "zod";
import { route, json, authed, HttpError } from "@/lib/api";
import { requireAssistantApi } from "@/lib/access";
import { getConversation, handBack, takeOver } from "@/lib/handoff";
import { handoffState } from "@/lib/conversation-view";

/** Take over a WhatsApp chat (the assistant goes quiet) or hand it back to the assistant. */
export const POST = route<{ id: string }>(async (req, { id }) => {
  const user = await authed();
  const c = getConversation(id);
  if (!c) throw new HttpError(404, "Conversation not found");
  requireAssistantApi(user, c.assistant_id, "reply", "Conversation not found");
  if (c.source !== "whatsapp") throw new HttpError(400, "Only WhatsApp conversations can be handed over.");
  const { action } = z.object({ action: z.enum(["take", "release"]) }).parse(await req.json());
  if (action === "take") takeOver(id, user.id);
  else handBack(id);
  return json({ handoff: handoffState(getConversation(id)!, user) });
});
