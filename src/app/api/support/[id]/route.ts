import { z } from "zod";
import { route, json, authed } from "@/lib/api";
import { STATUSES, type Status } from "@/lib/support";
import { setStatus } from "@/lib/support-store";

const schema = z.object({ status: z.enum(Object.keys(STATUSES) as [Status, ...Status[]]) });

/** Changes a request's status: customers can mark their own resolved; HelpHai staff can set any status. */
export const PATCH = route<{ id: string }>(async (req, { id }) => {
  const user = await authed();
  const { status } = schema.parse(await req.json());
  return json({ ticket: setStatus(user, id, status) });
});
