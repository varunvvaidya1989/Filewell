import "server-only";
import { z } from "zod";
import { db, now, type SheetColumn, type SheetMapping } from "@/lib/db";
import { newId } from "@/lib/ids";
import { HttpError } from "@/lib/api";
import { accessToken, ConnectionError, getConnectionFor, listConnections } from "@/lib/connections";
import { openAlerts, resolveAlert } from "@/lib/alerts";
import { pickerConfig } from "@/lib/google";
import { planFor } from "@/lib/plans";
import { getSpreadsheet, readRows, SheetsError, type SheetRef } from "@/lib/agent/providers/sheets/google-sheets";
import {
  fieldName,
  getMapping,
  headerFingerprint,
  listMappings,
  MAX_MAPPED_COLUMNS,
  MAX_MAPPINGS,
  parseColumns,
  trimHeaders,
  writableColumns,
} from "@/lib/agent/providers/sheets/mapping";

/** The owner's Records screen: Google Sheets connections and the tabs mapped as records. */

export function requireRecordsPlan(assistant: { user_id: string }) {
  const owner = db().prepare("SELECT plan FROM users WHERE id = ?").get(assistant.user_id) as { plan: string } | undefined;
  if (!planFor(owner?.plan).agentic) throw new HttpError(402, "Records need the Growth or Agency plan");
}

export type PublicMapping = Omit<SheetMapping, "columns_json"> & { columns: SheetColumn[] };

export function recordsSetup(assistantId: string, userId: string) {
  const connections = listConnections(assistantId, "sheets").map((c) => ({ ...c, can_pick: c.created_by === userId }));
  return {
    connections,
    mappings: listMappings(assistantId).map(({ columns_json, ...m }) => ({ ...m, columns: parseColumns({ columns_json }) })) as PublicMapping[],
    // Sheet reviews, and alerts about the Sheets sign-ins (their labels start "Google Sheets").
    alerts: openAlerts(assistantId).filter((a) => a.kind === "sheet_review" || connections.some((c) => a.message.startsWith(c.label))),
    picker: pickerConfig() ? { apiKey: pickerConfig()!.apiKey, appId: pickerConfig()!.appId } : null,
  };
}

function sheetsConnection(assistantId: string, connectionId: string): SheetRef {
  if (!getConnectionFor(assistantId, connectionId, "sheets")) throw new HttpError(404, "Google Sheets connection not found");
  return { assistantId, connectionId };
}

function asHttp(e: unknown): never {
  if (e instanceof SheetsError) {
    if (e.status === 401) throw new HttpError(409, "Google Sheets needs to be connected again");
    if (e.status === 403 || e.status === 404) throw new HttpError(404, "That spreadsheet can't be opened. Pick it again in Google, or check it wasn't deleted.");
    if (e.status === 400) throw new HttpError(400, "That tab or heading row can't be read. Check the tab name and heading row.");
    throw new HttpError(502, "Google Sheets didn't respond. Try again.");
  }
  throw e;
}

const spreadsheetId = z.string().regex(/^[A-Za-z0-9_-]{20,100}$/, "Not a spreadsheet id");

/**
 * What's in a picked spreadsheet: its tabs and, for one tab, the headings and a few rows so the owner
 * can say what each column is. Only the owner (manage) sees this; it is their own sheet.
 */
export async function inspectSpreadsheet(assistantId: string, q: { connection: string; spreadsheet: string; tab?: string | null; headerRow?: number }) {
  const ref = sheetsConnection(assistantId, q.connection);
  const id = spreadsheetId.parse(q.spreadsheet);
  try {
    const info = await getSpreadsheet(ref, id);
    const tab = q.tab && info.tabs.some((t) => t.title === q.tab) ? q.tab : info.tabs[0]?.title;
    if (!tab) return { ...info, tab: null, headers: [], samples: [] };
    const rows = await readRows(ref, id, tab, q.headerRow ?? 1, 4);
    const headers = trimHeaders(rows[0] || []);
    return { ...info, tab, headers, samples: rows.slice(1).map((r) => headers.map((_, i) => String(r[i] ?? "").slice(0, 80))) };
  } catch (e) {
    asHttp(e);
  }
}

const header = z.string().trim().min(1).max(100);

export const mappingInput = z.object({
  connection_id: z.string().min(1).max(64),
  spreadsheet_id: spreadsheetId,
  sheet_title: z.string().min(1).max(100),
  header_row: z.number().int().min(1).max(50),
  record_noun: z
    .string()
    .trim()
    .min(2)
    .max(30)
    .regex(/^[A-Za-z][A-Za-z ]*$/, "Use a simple word such as order or student"),
  key_column: header.nullable(),
  identity_column: header.nullable(),
  ref_column: header.nullable(),
  columns: z
    .array(
      z.object({
        header,
        access: z.enum(["rw", "ro", "hidden"]),
        type: z.enum(["text", "number", "date", "phone", "enum"]),
        enum: z.array(z.string().trim().min(1).max(60)).max(30).optional(),
        description: z.string().trim().max(200).optional(),
        required: z.boolean().optional(),
      }),
    )
    .max(MAX_MAPPED_COLUMNS),
  allow_add: z.boolean(),
  allow_update: z.boolean(),
});
export type MappingInput = z.infer<typeof mappingInput>;

/**
 * Saves a mapping after checking it against the sheet as it is now. Saving is also how the owner
 * approves changed headings: the fingerprint is taken again and the mapping goes back to active.
 */
export async function saveMapping(assistantId: string, userId: string, input: MappingInput, existingId?: string): Promise<SheetMapping> {
  const ref = sheetsConnection(assistantId, input.connection_id);
  const existing = existingId ? getMapping(assistantId, existingId) : null;
  if (existingId && !existing) throw new HttpError(404, "Sheet not found");
  if (!existing && listMappings(assistantId).length >= MAX_MAPPINGS) throw new HttpError(400, `At most ${MAX_MAPPINGS} sheets per assistant`);

  let info: Awaited<ReturnType<typeof getSpreadsheet>>;
  let headers: string[];
  try {
    info = await getSpreadsheet(ref, input.spreadsheet_id);
    if (!info.tabs.some((t) => t.title === input.sheet_title)) throw new HttpError(400, `There's no tab called "${input.sheet_title}"`);
    headers = trimHeaders((await readRows(ref, input.spreadsheet_id, input.sheet_title, input.header_row, 1))[0] || []);
  } catch (e) {
    if (e instanceof HttpError) throw e;
    asHttp(e);
  }
  if (!headers.length) throw new HttpError(400, `Row ${input.header_row} of "${input.sheet_title}" has no headings`);
  const has = (h: string | null) => !h || headers.includes(h);
  const special = [input.key_column, input.identity_column, input.ref_column].filter((h): h is string => Boolean(h));
  for (const h of [...input.columns.map((c) => c.header), ...special]) if (!has(h)) throw new HttpError(400, `The sheet has no column "${h}"`);
  if (new Set(special).size !== special.length) throw new HttpError(400, "The id, phone and reference columns must be different columns");
  if (new Set(input.columns.map((c) => c.header)).size !== input.columns.length) throw new HttpError(400, "Each column can be listed once");

  // Field names stay the same for columns the mapping already had, so tool schemas don't churn.
  const before = new Map((existing ? parseColumns(existing) : []).map((c) => [c.header, c.field]));
  const used = new Set<string>(before.values());
  const columns: SheetColumn[] = [];
  for (const c of input.columns) {
    // The phone and reference columns are filled by Filewell, never shown to or written by the model.
    if (c.header === input.identity_column || c.header === input.ref_column) continue;
    if (c.type === "enum" && !c.enum?.length) throw new HttpError(400, `List the allowed values for "${c.header}"`);
    const field = before.get(c.header) ?? fieldName(c.header, used);
    columns.push({
      header: c.header,
      field,
      access: c.access,
      type: c.type,
      ...(c.type === "enum" ? { enum: [...new Set(c.enum)] } : {}),
      ...(c.description ? { description: c.description } : {}),
      ...(c.required && c.access === "rw" ? { required: true } : {}),
    });
  }
  // The id column is how customers name a row: the assistant should see it.
  if (input.key_column && !columns.some((c) => c.header === input.key_column))
    columns.push({ header: input.key_column, field: before.get(input.key_column) ?? fieldName(input.key_column, used), access: "ro", type: "text" });

  const draft = { ...input, columns_json: JSON.stringify(columns) } as unknown as SheetMapping;
  if (input.allow_add) {
    if (!input.ref_column) throw new HttpError(400, "Adding rows needs a reference column Filewell can write to (so a retry never adds the same row twice)");
    if (!writableColumns(draft, columns, { forUpdate: false }).length) throw new HttpError(400, "Adding rows needs at least one column the assistant can fill in");
  }
  if (input.allow_update) {
    if (!input.key_column || !input.identity_column) throw new HttpError(400, "Changing rows needs an id column and a phone column, so customers can only change their own rows");
    if (!writableColumns(draft, columns, { forUpdate: true }).length) throw new HttpError(400, "Changing rows needs at least one column the assistant can change");
  }
  const t = now();
  const id = existing?.id ?? newId("shm");
  const values = {
    connection_id: input.connection_id,
    spreadsheet_id: input.spreadsheet_id,
    spreadsheet_title: info.title,
    sheet_title: input.sheet_title,
    header_row: input.header_row,
    record_noun: input.record_noun.trim().toLowerCase(),
    key_column: input.key_column,
    identity_column: input.identity_column,
    ref_column: input.ref_column,
    columns_json: JSON.stringify(columns),
    header_fingerprint: headerFingerprint(headers),
    allow_add: input.allow_add ? 1 : 0,
    allow_update: input.allow_update ? 1 : 0,
  };
  if (existing)
    db()
      .prepare(
        `UPDATE sheet_mappings SET connection_id = @connection_id, spreadsheet_id = @spreadsheet_id, spreadsheet_title = @spreadsheet_title, sheet_title = @sheet_title,
           header_row = @header_row, record_noun = @record_noun, key_column = @key_column, identity_column = @identity_column, ref_column = @ref_column,
           columns_json = @columns_json, header_fingerprint = @header_fingerprint, allow_add = @allow_add, allow_update = @allow_update,
           status = 'active', status_reason = NULL, last_validated_at = @t, updated_at = @t
         WHERE id = @id AND assistant_id = @assistant_id`,
      )
      .run({ ...values, t, id, assistant_id: assistantId });
  else
    db()
      .prepare(
        `INSERT INTO sheet_mappings (id, assistant_id, connection_id, spreadsheet_id, spreadsheet_title, sheet_title, header_row, record_noun, key_column, identity_column,
           ref_column, columns_json, header_fingerprint, allow_add, allow_update, status, last_validated_at, created_by, created_at, updated_at)
         VALUES (@id, @assistant_id, @connection_id, @spreadsheet_id, @spreadsheet_title, @sheet_title, @header_row, @record_noun, @key_column, @identity_column,
           @ref_column, @columns_json, @header_fingerprint, @allow_add, @allow_update, 'active', @t, @user, @t, @t)`,
      )
      .run({ ...values, t, id, assistant_id: assistantId, user: userId });
  resolveAlert(`sheet:${id}`);
  return getMapping(assistantId, id)!;
}

export function deleteMapping(assistantId: string, id: string): boolean {
  const changed = db().prepare("DELETE FROM sheet_mappings WHERE id = ? AND assistant_id = ?").run(id, assistantId).changes;
  if (changed) resolveAlert(`sheet:${id}`);
  return changed > 0;
}

/**
 * A short-lived access token for the Google Picker in the owner's browser. Only for Sheets connections
 * (drive.file grant: no calendar access) and only for the person who signed in with that account, so
 * a teammate can't browse someone else's Drive.
 */
export async function pickerToken(assistantId: string, connectionId: string, userId: string) {
  const c = getConnectionFor(assistantId, connectionId, "sheets");
  if (!c) throw new HttpError(404, "Google Sheets connection not found");
  if (c.created_by !== userId) throw new HttpError(403, "Only the person who connected this Google account can pick its files");
  const cfg = pickerConfig();
  if (!cfg) throw new HttpError(503, "The Google Picker isn't set up on this server (GOOGLE_PICKER_API_KEY / GOOGLE_PROJECT_NUMBER)");
  try {
    return { accessToken: await accessToken(assistantId, connectionId), ...cfg };
  } catch (e) {
    if (e instanceof ConnectionError) throw new HttpError(409, "Google Sheets needs to be connected again");
    throw e;
  }
}
