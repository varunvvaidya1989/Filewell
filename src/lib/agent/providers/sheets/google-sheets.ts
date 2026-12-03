import "server-only";
import { accessToken, ConnectionError, recordResult } from "@/lib/connections";
import { GOOGLE_HOSTS } from "@/lib/google";
import { fixedHostFetch, NetError, type NetResponse } from "@/lib/net";

/**
 * Google Sheets API calls for records (Phase 3). The connection's grant is drive.file, so only
 * spreadsheets the owner picked in the Google Picker can be opened. Every call adds the token,
 * retries once with a fresh token after a 401, and records the outcome on the connection.
 *
 * Writes use valueInputOption=RAW: text a customer typed is stored as text, never run as a formula.
 */

const API = "https://sheets.googleapis.com/v4/spreadsheets";

/** Most rows read from one tab (header included). */
export const MAX_ROWS = 5_000;
/** Columns A..ZZ. */
export const MAX_COLUMNS = 702;

export class SheetsError extends Error {
  constructor(
    public status: number,
    message: string,
    public retryable: boolean,
  ) {
    super(message);
    this.name = "SheetsError";
  }
}

export type SheetRef = { assistantId: string; connectionId: string };

async function call(ref: SheetRef, method: string, url: string, body?: unknown, opts: { timeoutMs?: number; maxBytes?: number } = {}): Promise<NetResponse> {
  const send = async (token: string) =>
    fixedHostFetch(
      url,
      { method, headers: { authorization: `Bearer ${token}`, ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined },
      GOOGLE_HOSTS,
      { timeoutMs: opts.timeoutMs ?? 10_000, maxBytes: opts.maxBytes ?? 5_000_000 },
    );
  let res: NetResponse;
  try {
    res = await send(await accessToken(ref.assistantId, ref.connectionId));
    if (res.status === 401) res = await send(await accessToken(ref.assistantId, ref.connectionId, true));
  } catch (e) {
    if (e instanceof ConnectionError) throw new SheetsError(401, e.message, false);
    if (e instanceof NetError) {
      recordResult(ref.assistantId, ref.connectionId, false, e.message);
      throw new SheetsError(0, e.message, true);
    }
    throw e;
  }
  if (res.status >= 200 && res.status < 300) {
    recordResult(ref.assistantId, ref.connectionId, true);
    return res;
  }
  let message = `Google Sheets error ${res.status}`;
  try {
    message = res.json<{ error?: { message?: string } }>().error?.message || message;
  } catch {
    /* not JSON */
  }
  // 5xx and 429 are Google's problem and count against the connection. 403/404 are about one file
  // (not picked, deleted, or sharing changed): the mapping goes to review, the connection stays up.
  const retryable = res.status >= 500 || res.status === 429;
  if (retryable || res.status === 401) recordResult(ref.assistantId, ref.connectionId, false, message);
  throw new SheetsError(res.status, message.slice(0, 300), retryable);
}

/** 'Fees 2026' → `'Fees 2026'` (single quotes doubled), as A1 notation needs. */
export const quoteTab = (tab: string) => `'${tab.replace(/'/g, "''")}'`;

/** 0 → A, 25 → Z, 26 → AA. */
export function columnLetter(index: number): string {
  let n = index + 1;
  let s = "";
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

const range = (spreadsheetId: string, a1: string) => `${API}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(a1)}`;

export type SpreadsheetInfo = { title: string; tabs: { title: string; sheetId: number }[] };

export async function getSpreadsheet(ref: SheetRef, spreadsheetId: string): Promise<SpreadsheetInfo> {
  const q = new URLSearchParams({ fields: "properties.title,sheets.properties(sheetId,title)" });
  const res = await call(ref, "GET", `${API}/${encodeURIComponent(spreadsheetId)}?${q}`, undefined, { maxBytes: 500_000 });
  const body = res.json<{ properties?: { title?: string }; sheets?: { properties?: { sheetId?: number; title?: string } }[] }>();
  return {
    title: (body.properties?.title || "").slice(0, 200),
    tabs: (body.sheets || []).filter((s) => typeof s.properties?.title === "string").map((s) => ({ title: s.properties!.title!, sheetId: s.properties!.sheetId ?? 0 })),
  };
}

/** The heading row and the rows under it, as displayed in the sheet. Row 0 is the heading row. */
export async function readRows(ref: SheetRef, spreadsheetId: string, tab: string, headerRow: number, maxRows = MAX_ROWS): Promise<string[][]> {
  const a1 = `${quoteTab(tab)}!A${headerRow}:${columnLetter(MAX_COLUMNS - 1)}${headerRow + maxRows - 1}`;
  const q = new URLSearchParams({ majorDimension: "ROWS", valueRenderOption: "FORMATTED_VALUE" });
  const res = await call(ref, "GET", `${range(spreadsheetId, a1)}?${q}`, undefined, { timeoutMs: 15_000 });
  const values = res.json<{ values?: unknown[][] }>().values || [];
  return values.map((row) => (Array.isArray(row) ? row.map((v) => (v == null ? "" : String(v))) : []));
}

export async function readHeader(ref: SheetRef, spreadsheetId: string, tab: string, headerRow: number): Promise<string[]> {
  return (await readRows(ref, spreadsheetId, tab, headerRow, 1))[0] || [];
}

/** Adds one row under the table that starts at the heading row. */
export async function appendRow(ref: SheetRef, spreadsheetId: string, tab: string, headerRow: number, values: string[]): Promise<void> {
  const q = new URLSearchParams({ valueInputOption: "RAW", insertDataOption: "INSERT_ROWS" });
  await call(ref, "POST", `${range(spreadsheetId, `${quoteTab(tab)}!A${headerRow}`)}:append?${q}`, { majorDimension: "ROWS", values: [values] });
}

/** Sets single cells (1-based sheet row, 0-based column). Other cells in the row are left alone. */
export async function updateCells(ref: SheetRef, spreadsheetId: string, tab: string, cells: { row: number; col: number; value: string }[]): Promise<void> {
  if (!cells.length) return;
  await call(ref, "POST", `${API}/${encodeURIComponent(spreadsheetId)}/values:batchUpdate`, {
    valueInputOption: "RAW",
    data: cells.map((c) => ({ range: `${quoteTab(tab)}!${columnLetter(c.col)}${c.row}`, majorDimension: "ROWS", values: [[c.value]] })),
  });
}
