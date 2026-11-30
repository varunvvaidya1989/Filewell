import { route, json, authedOwner } from "@/lib/api";
import { revokeInvite } from "@/lib/clients";

export const DELETE = route<{ id: string }>(async (_req, { id }) => {
  const owner = await authedOwner();
  revokeInvite(owner, id);
  return json({ ok: true });
});
