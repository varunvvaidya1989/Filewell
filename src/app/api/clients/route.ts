import { z } from "zod";
import { route, json, authedOwner } from "@/lib/api";
import { appUrl } from "@/lib/config";
import { planFor } from "@/lib/plans";
import { clientSeatsUsed, createInvite, listClients, listPendingInvites } from "@/lib/clients";

export const GET = route(async () => {
  const owner = await authedOwner();
  return json({
    clients: listClients(owner.id),
    invites: listPendingInvites(owner.id),
    seats: { used: clientSeatsUsed(owner.id), limit: planFor(owner.plan).clientLogins },
  });
});

const inviteBody = z.object({
  email: z.string().trim().email("Enter a valid email"),
  assistantIds: z.array(z.string().min(1)).min(1, "Choose at least one assistant").max(100),
  permissions: z.array(z.string()).min(1, "Choose at least one permission").max(10),
});

/** Creates an invite and returns its link once. Only a hash of the token is stored. */
export const POST = route(async (req) => {
  const owner = await authedOwner();
  const body = inviteBody.parse(await req.json());
  return json({ invite: createInvite(owner, body, appUrl()) }, 201);
});
