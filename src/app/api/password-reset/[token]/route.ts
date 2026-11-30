import { z } from "zod";
import { route, json, HttpError } from "@/lib/api";
import { startSession } from "@/lib/auth";
import { redeemResetLink } from "@/lib/password-reset";
import { clientIp, rateLimit } from "@/lib/ratelimit";

const body = z.object({ password: z.string().min(8, "Password must be at least 8 characters").max(200) });

/** Sets a new password from a reset link and signs in; other sessions are signed out. */
export const POST = route<{ token: string }>(async (req, { token }) => {
  if (!rateLimit(`reset:${clientIp(req)}`, 20, 10 * 60_000)) throw new HttpError(429, "Too many attempts. Try again in a few minutes.");
  const { password } = body.parse(await req.json());
  const userId = await redeemResetLink(token, password);
  await startSession(userId);
  return json({ ok: true });
});
