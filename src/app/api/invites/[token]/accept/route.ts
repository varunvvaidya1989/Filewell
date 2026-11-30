import { route, json, authed, HttpError } from "@/lib/api";
import { acceptInvite } from "@/lib/clients";
import { clientIp, rateLimit } from "@/lib/ratelimit";

/** A signed-in user accepts an invite sent to their email. */
export const POST = route<{ token: string }>(async (req, { token }) => {
  if (!rateLimit(`invite:${clientIp(req)}`, 20, 10 * 60_000)) throw new HttpError(429, "Too many attempts. Try again in a few minutes.");
  const user = await authed();
  acceptInvite(token, user);
  return json({ ok: true });
});
