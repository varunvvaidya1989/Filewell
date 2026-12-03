import { z } from "zod";
import { route, json, HttpError } from "@/lib/api";
import { startSession, verifyLogin } from "@/lib/auth";

const schema = z.object({ email: z.string().trim().email("Enter a valid email"), password: z.string().min(1) });

export const POST = route(async (req) => {
  const body = schema.parse(await req.json());
  const user = await verifyLogin(body.email, body.password);
  if (!user) throw new HttpError(401, "Incorrect email or password. If you signed up with Google, use Continue with Google.");
  await startSession(user.id);
  return json({ ok: true });
});
