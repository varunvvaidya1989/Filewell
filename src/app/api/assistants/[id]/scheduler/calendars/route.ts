import { route, json, authed, HttpError } from "@/lib/api";
import { requireAssistantApi } from "@/lib/access";
import { getConnectionFor } from "@/lib/connections";
import { CalendarError, listCalendars } from "@/lib/agent/providers/scheduler/google-calendar";

export const runtime = "nodejs";

/** Calendars of one of this assistant's Google connections, to map staff and rooms to. */
export const GET = route<{ id: string }>(async (req, { id }) => {
  const user = await authed();
  requireAssistantApi(user, id, "manage");
  const connectionId = new URL(req.url).searchParams.get("connection") || "";
  if (!getConnectionFor(id, connectionId, "calendar")) throw new HttpError(404, "Connection not found");
  try {
    return json({ calendars: await listCalendars({ assistantId: id, connectionId }) });
  } catch (e) {
    if (e instanceof CalendarError) throw new HttpError(502, e.status === 401 ? "Google needs to be connected again" : "Google Calendar didn't respond. Try again.");
    throw e;
  }
});
