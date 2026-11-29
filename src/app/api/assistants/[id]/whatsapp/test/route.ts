import { z } from "zod";
import { route, json, authed, HttpError } from "@/lib/api";
import { getOwnedAssistant } from "@/lib/assistants";
import { channelForAssistant, GraphError, sendHelloWorld } from "@/lib/whatsapp";
import { rateLimit } from "@/lib/ratelimit";

// Sends Meta's pre-approved "hello_world" template to check the number and token work.
export const POST = route<{ id: string }>(async (req, { id }) => {
  const user = await authed();
  if (!getOwnedAssistant(user, id)) throw new HttpError(404, "Assistant not found");
  const channel = channelForAssistant(id);
  if (!channel) throw new HttpError(400, "Connect WhatsApp first");
  if (!rateLimit(`wa-test:${id}`, 5, 60_000)) throw new HttpError(429, "Too many test messages — wait a minute");
  const { to } = z
    .object({ to: z.string().trim().transform((v) => v.replace(/[^\d]/g, "")).pipe(z.string().regex(/^\d{10,15}$/, "Enter the number with country code, e.g. 919876543210")) })
    .parse(await req.json());
  try {
    await sendHelloWorld(channel, to);
  } catch (e) {
    if (e instanceof GraphError) throw new HttpError(502, `WhatsApp: ${e.message}`);
    throw e;
  }
  return json({ ok: true });
});
