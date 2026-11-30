import { z } from "zod";
import { route, json, authed, authedOwner } from "@/lib/api";
import { createAssistant } from "@/lib/assistants";
import { listAssistantsFor } from "@/lib/clients";

export const GET = route(async () => {
  const user = await authed();
  return json({ assistants: listAssistantsFor(user) });
});

export const POST = route(async (req) => {
  // Clients can't create assistants; they only see the ones shared with them.
  const user = await authedOwner();
  const { name } = z.object({ name: z.string().trim().min(1, "Name is required").max(80) }).parse(await req.json());
  return json({ assistant: createAssistant(user, name) }, 201);
});
