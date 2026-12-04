import { route, json, authed } from "@/lib/api";
import { getProfile, saveProfile } from "@/lib/profile-store";

/** The signed-in person's profile: contact details, business details and address. */
export const GET = route(async () => {
  const user = await authed();
  return json({ profile: getProfile(user) });
});

/**
 * Saves any subset of profile fields (merged over what's saved, then validated as a whole).
 * Client logins can only change their name, phone, job title and WhatsApp preference.
 */
export const PATCH = route(async (req) => {
  const user = await authed();
  const body = (await req.json()) as Record<string, unknown>;
  const profile = saveProfile(user, body && typeof body === "object" ? body : {});
  return json({ profile });
});
