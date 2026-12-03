import { route, json, authed } from "@/lib/api";
import { requireAssistantApi } from "@/lib/access";
import { pickerToken } from "@/lib/sheets-admin";

export const runtime = "nodejs";

/**
 * A short-lived drive.file access token for the Google Picker, for the person who connected that
 * Sheets account. Never cached: the browser asks each time it opens the Picker.
 */
export const GET = route<{ id: string }>(async (req, { id }) => {
  const user = await authed();
  requireAssistantApi(user, id, "manage");
  const connection = new URL(req.url).searchParams.get("connection") || "";
  const res = json(await pickerToken(id, connection, user.id));
  res.headers.set("cache-control", "no-store");
  return res;
});
