import { route, json, authed } from "@/lib/api";
import { requireAssistantApi } from "@/lib/access";
import { inspectSpreadsheet } from "@/lib/sheets-admin";

export const runtime = "nodejs";

/** Tabs of a picked spreadsheet, and the headings and first rows of one tab, for the mapping form. */
export const GET = route<{ id: string }>(async (req, { id }) => {
  const user = await authed();
  requireAssistantApi(user, id, "manage");
  const q = new URL(req.url).searchParams;
  const headerRow = Number(q.get("header_row") || 1);
  return json(
    await inspectSpreadsheet(id, {
      connection: q.get("connection") || "",
      spreadsheet: q.get("spreadsheet") || "",
      tab: q.get("tab"),
      headerRow: Number.isInteger(headerRow) && headerRow >= 1 && headerRow <= 50 ? headerRow : 1,
    }),
  );
});
