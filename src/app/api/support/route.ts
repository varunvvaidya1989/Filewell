import { route, json, authedOwner, HttpError } from "@/lib/api";
import { rateLimit } from "@/lib/ratelimit";
import { createTicket, listTickets } from "@/lib/support-store";

/** The signed-in agency's own support requests. */
export const GET = route(async () => {
  const user = await authedOwner();
  return json({ tickets: listTickets(user.id) });
});

/** Opens a support request (question, billing, feedback or grievance) with the HelpHai team. */
export const POST = route(async (req) => {
  const user = await authedOwner();
  if (!rateLimit(`support:new:${user.id}`, 6, 60 * 60_000)) throw new HttpError(429, "You've opened several requests in the last hour. Reply on an existing one, or try again later.");
  const ticket = createTicket(user, await req.json());
  return json({ ticket }, 201);
});
