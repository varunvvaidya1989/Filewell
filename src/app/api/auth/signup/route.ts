import { z } from "zod";
import { route, json, HttpError } from "@/lib/api";
import { createUser, findUserByEmail, startSession } from "@/lib/auth";

const schema = z.object({
  name: z.string().trim().max(100).default(""),
  email: z.string().trim().email("Enter a valid email"),
  password: z.string().min(8, "Password must be at least 8 characters").max(200),
});

export const POST = route(async (req) => {
  const body = schema.parse(await req.json());
  if (findUserByEmail(body.email)) throw new HttpError(409, "An account with that email already exists");
  const user = await createUser(body.email, body.password, body.name);
  await startSession(user.id);
  return json({ ok: true });
});
