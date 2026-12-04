import { z } from "zod";
import { route, json, authedOwner } from "@/lib/api";
import { saveProfile, skipOnboarding } from "@/lib/profile-store";

const schema = z.object({ skip: z.boolean().optional(), profile: z.record(z.string(), z.unknown()).optional() });

/** The one-time welcome step for agency owners: save what they entered, or skip it for now. */
export const POST = route(async (req) => {
  const user = await authedOwner();
  const body = schema.parse(await req.json());
  if (body.skip) {
    skipOnboarding(user.id);
    return json({ ok: true });
  }
  saveProfile(user, body.profile ?? {}, { finishOnboarding: true });
  return json({ ok: true });
});
