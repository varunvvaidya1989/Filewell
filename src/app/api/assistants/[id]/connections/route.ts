import { route, json, authed, HttpError } from "@/lib/api";
import { requireAssistantApi } from "@/lib/access";
import { disconnect, listConnections } from "@/lib/connections";

export const runtime = "nodejs";

export const GET = route<{ id: string }>(async (_req, { id }) => {
  const user = await authed();
  requireAssistantApi(user, id, "manage");
  return json({ connections: listConnections(id) });
});

/** Disconnects an account (Google is told to drop the grant). Staff on its calendars stop being bookable. */
export const DELETE = route<{ id: string }>(async (req, { id }) => {
  const user = await authed();
  requireAssistantApi(user, id, "manage");
  const connectionId = new URL(req.url).searchParams.get("connection") || "";
  if (!(await disconnect(id, connectionId))) throw new HttpError(404, "Connection not found");
  return json({ ok: true });
});
