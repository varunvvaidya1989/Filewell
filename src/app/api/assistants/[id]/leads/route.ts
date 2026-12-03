import { z } from "zod";
import { route, json, authed, HttpError } from "@/lib/api";
import { requireAssistantApi } from "@/lib/access";
import { LEAD_STATUSES, listLeads, setLeadStatus } from "@/lib/leads";

export const runtime = "nodejs";

export const GET = route<{ id: string }>(async (_req, { id }) => {
  const user = await authed();
  requireAssistantApi(user, id, "inbox");
  return json({ leads: listLeads(id) });
});

const patch = z.object({ leadId: z.string().min(1).max(64), status: z.enum(LEAD_STATUSES) });

/** Marks a lead contacted or closed (people who can reply to customers). */
export const PATCH = route<{ id: string }>(async (req, { id }) => {
  const user = await authed();
  requireAssistantApi(user, id, "reply");
  const body = patch.parse(await req.json());
  if (!setLeadStatus(id, body.leadId, body.status)) throw new HttpError(404, "Lead not found");
  return json({ ok: true });
});
