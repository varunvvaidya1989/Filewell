import { route, json, authed, HttpError } from "@/lib/api";
import { getOwnedAssistant } from "@/lib/assistants";
import { db } from "@/lib/db";
import { newPublicKey } from "@/lib/ids";

export const POST = route<{ id: string }>(async (_req, { id }) => {
  const user = await authed();
  if (!getOwnedAssistant(user, id)) throw new HttpError(404, "Assistant not found");
  const key = newPublicKey();
  db().prepare("UPDATE assistants SET public_key = ? WHERE id = ?").run(key, id);
  return json({ public_key: key });
});
