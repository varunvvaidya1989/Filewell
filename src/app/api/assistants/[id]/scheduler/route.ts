import { route, json, authed } from "@/lib/api";
import { requireAssistantApi } from "@/lib/access";
import { requireSchedulerPlan, saveSetup, schedulerSetup, setupInput } from "@/lib/scheduler-admin";

export const runtime = "nodejs";

/** The booking setup: settings, staff and rooms, services, hours, closures, connections and the latest draft. */
export const GET = route<{ id: string }>(async (_req, { id }) => {
  const user = await authed();
  requireAssistantApi(user, id, "manage");
  return json(schedulerSetup(id));
});

export const PUT = route<{ id: string }>(async (req, { id }) => {
  const user = await authed();
  const { assistant } = requireAssistantApi(user, id, "manage");
  const body = setupInput.parse(await req.json());
  if (body.settings.status === "active") requireSchedulerPlan(assistant);
  saveSetup(id, body);
  return json(schedulerSetup(id));
});
