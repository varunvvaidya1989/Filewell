import { route, json, authed, HttpError } from "@/lib/api";
import { requireAssistantApi } from "@/lib/access";
import { deleteMapping, mappingInput, recordsSetup, requireRecordsPlan, saveMapping } from "@/lib/sheets-admin";

export const runtime = "nodejs";

/** Changes a mapping. Saving also approves the sheet's current headings and puts it back online. */
export const PUT = route<{ id: string; mappingId: string }>(async (req, { id, mappingId }) => {
  const user = await authed();
  const { assistant } = requireAssistantApi(user, id, "manage");
  requireRecordsPlan(assistant);
  const body = mappingInput.parse(await req.json());
  await saveMapping(id, user.id, body, mappingId);
  return json(recordsSetup(id, user.id));
});

export const DELETE = route<{ id: string; mappingId: string }>(async (_req, { id, mappingId }) => {
  const user = await authed();
  requireAssistantApi(user, id, "manage");
  if (!deleteMapping(id, mappingId)) throw new HttpError(404, "Sheet not found");
  return json(recordsSetup(id, user.id));
});
