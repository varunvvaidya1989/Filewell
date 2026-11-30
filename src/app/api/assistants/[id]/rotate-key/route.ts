import { route, json, authed, HttpError } from "@/lib/api";
import { requireAssistantApi } from "@/lib/access";
import { db } from "@/lib/db";
import { newPublicKey } from "@/lib/ids";

export const POST = route<{ id: string }>(async (_req, { id }) => {
  const user = await authed();
  requireAssistantApi(user, id, "manage");
  const key = newPublicKey();
  db().prepare("UPDATE assistants SET public_key = ? WHERE id = ?").run(key, id);
  return json({ public_key: key });
});
