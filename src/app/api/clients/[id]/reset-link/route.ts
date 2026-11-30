import { route, json, authedOwner } from "@/lib/api";
import { appUrl } from "@/lib/config";
import { createClientResetLink } from "@/lib/password-reset";

/** Creates a single-use password reset link for one of the agency's clients. */
export const POST = route<{ id: string }>(async (_req, { id }) => {
  const owner = await authedOwner();
  return json({ reset: createClientResetLink(owner, id, appUrl()) }, 201);
});
