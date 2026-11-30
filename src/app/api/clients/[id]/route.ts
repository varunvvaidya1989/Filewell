import { z } from "zod";
import { route, json, authedOwner } from "@/lib/api";
import { removeClient, setClientAccess } from "@/lib/clients";

const accessBody = z.object({ assistantId: z.string().min(1), permissions: z.array(z.string()).max(10) });

/** Sets a client's permissions on one assistant (empty list removes that assistant). */
export const PATCH = route<{ id: string }>(async (req, { id }) => {
  const owner = await authedOwner();
  const body = accessBody.parse(await req.json());
  setClientAccess(owner, id, body.assistantId, body.permissions);
  return json({ ok: true });
});

/** Removes the client from all of this account's assistants. */
export const DELETE = route<{ id: string }>(async (_req, { id }) => {
  const owner = await authedOwner();
  removeClient(owner, id);
  return json({ ok: true });
});
