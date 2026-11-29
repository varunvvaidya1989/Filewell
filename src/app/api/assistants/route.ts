import { z } from "zod";
import { route, json, authed } from "@/lib/api";
import { createAssistant, listAssistants } from "@/lib/assistants";

export const GET = route(async () => {
  const user = await authed();
  return json({ assistants: listAssistants(user.id) });
});

export const POST = route(async (req) => {
  const user = await authed();
  const { name } = z.object({ name: z.string().trim().min(1, "Name is required").max(80) }).parse(await req.json());
  return json({ assistant: createAssistant(user, name) }, 201);
});
