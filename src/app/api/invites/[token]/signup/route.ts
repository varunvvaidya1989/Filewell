import { z } from "zod";
import { route, json, HttpError } from "@/lib/api";
import { startSession } from "@/lib/auth";
import { createClientFromInvite } from "@/lib/clients";
import { clientIp, rateLimit } from "@/lib/ratelimit";

const body = z.object({
  name: z.string().trim().min(1, "Enter your name").max(100),
  password: z.string().min(8, "Password must be at least 8 characters").max(200),
});

/** Creates a client account for the invite's email address and signs it in. */
export const POST = route<{ token: string }>(async (req, { token }) => {
  if (!rateLimit(`invite:${clientIp(req)}`, 20, 10 * 60_000)) throw new HttpError(429, "Too many attempts. Try again in a few minutes.");
  const input = body.parse(await req.json());
  const userId = await createClientFromInvite(token, input);
  await startSession(userId);
  return json({ ok: true });
});
