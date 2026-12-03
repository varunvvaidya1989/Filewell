import { route, json, authed } from "@/lib/api";
import { requireAssistantApi } from "@/lib/access";
import { mappingInput, recordsSetup, requireRecordsPlan, saveMapping } from "@/lib/sheets-admin";

export const runtime = "nodejs";

/** Records: the Google Sheets connections and the tabs mapped as records. */
export const GET = route<{ id: string }>(async (_req, { id }) => {
  const user = await authed();
  requireAssistantApi(user, id, "manage");
  return json(recordsSetup(id, user.id));
});

/** Maps a new tab (checked against the sheet as it is now). */
export const POST = route<{ id: string }>(async (req, { id }) => {
  const user = await authed();
  const { assistant } = requireAssistantApi(user, id, "manage");
  requireRecordsPlan(assistant);
  const body = mappingInput.parse(await req.json());
  await saveMapping(id, user.id, body);
  return json(recordsSetup(id, user.id), 201);
});
