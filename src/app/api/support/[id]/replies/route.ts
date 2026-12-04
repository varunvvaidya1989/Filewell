import { z } from "zod";
import { route, json, authed, HttpError } from "@/lib/api";
import { rateLimit } from "@/lib/ratelimit";
import { STATUSES, replySchema, type Status } from "@/lib/support";
import { addReply } from "@/lib/support-store";

const schema = replySchema.extend({ status: z.enum(Object.keys(STATUSES) as [Status, ...Status[]]).optional() });

/** Adds a message to a request, from its owner or from HelpHai staff (admins). */
export const POST = route<{ id: string }>(async (req, { id }) => {
  const user = await authed();
  if (!rateLimit(`support:reply:${user.id}`, 40, 10 * 60_000)) throw new HttpError(429, "Too many messages. Wait a few minutes and try again.");
  const { body, status } = schema.parse(await req.json());
  return json({ ticket: addReply(user, id, body, status) }, 201);
});
