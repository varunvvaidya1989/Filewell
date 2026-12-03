/**
 * Sheets fixtures: a fake Google Sheets API behind a stubbed `fetch` (no network), a Sheets
 * connection, and an "Orders" tab mapped as records.
 */
import crypto from "node:crypto";
import { vi } from "vitest";
import { db, type Assistant, type SheetMapping } from "@/lib/db";
import { saveGoogleConnection } from "@/lib/connections";
import { saveMapping, type MappingInput } from "@/lib/sheets-admin";
import { sheetsProvider } from "@/lib/agent/providers/sheets";
import type { ToolMeta, TurnState } from "@/lib/agent/types";

process.env.ENCRYPTION_KEYS ??= JSON.stringify({ k1: crypto.randomBytes(32).toString("base64") });
process.env.GOOGLE_CLIENT_ID = "cid";
process.env.GOOGLE_CLIENT_SECRET = "csecret";

export const SHEET_ID = "1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789";
export const ASHA = "919876543210";
export const RAVI = "919812345678";

export const HEADERS = ["Order ID", "Customer", "Phone", "Item", "Status", "Delivery address", "Internal note", "Filewell ref"];
export const ORDERS = () => [
  [...HEADERS],
  ["1042", "Asha", "+91 98765 43210", "Cake", "Ready for pickup", "12 MG Road", "VIP discount 20%", ""],
  ["1043", "Ravi", "09812345678", "Bread", "Baking", "4 FC Road", "owes ₹500", ""],
  [],
  ["1044", "Asha", "9876543210", "Cookies", "Delivered", "12 MG Road"],
];

export type Call = { url: string; method: string; body: string };

/** One fake spreadsheet: tab title → rows (row 1 first). */
export const fake = {
  title: "Bakery orders",
  tabs: {} as Record<string, string[][]>,
  calls: [] as Call[],
  /** Return a Response to fail a call. */
  fail: null as null | ((c: Call) => Response | undefined),
};

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const colIndex = (letters: string) => [...letters].reduce((n, ch) => n * 26 + (ch.charCodeAt(0) - 64), 0) - 1;

function parseA1(a1: string) {
  const m = /^'((?:[^']|'')*)'!([A-Z]+)(\d+)(?::([A-Z]+)(\d+))?$/.exec(a1);
  if (!m) throw new Error(`bad range ${a1}`);
  return { tab: m[1].replace(/''/g, "'"), col: colIndex(m[2]), row: Number(m[3]), endRow: m[5] ? Number(m[5]) : Number(m[3]) };
}

/** Like the real API: trailing empty cells and rows are left out; empty rows in between are []. */
function trimmed(rows: string[][]) {
  const out = rows.map((r) => {
    const x = [...(r || [])];
    while (x.length && (x[x.length - 1] ?? "") === "") x.pop();
    return x;
  });
  while (out.length && !out[out.length - 1].length) out.pop();
  return out;
}

/** `passthrough`: other hosts use the real fetch (evals call the real model); otherwise they get a 404. */
export function installFakeSheets(o: { passthrough?: boolean } = {}) {
  fake.tabs = { Orders: ORDERS(), Notes: [["Note"]] };
  fake.calls = [];
  fake.fail = null;
  const real = globalThis.fetch;
  vi.stubGlobal("fetch", async (url: string | URL | Request, init: RequestInit = {}) => {
    const href = typeof url === "string" ? url : url instanceof URL ? url.href : url.url;
    if (new URL(href).hostname !== "sheets.googleapis.com") {
      if (o.passthrough) return real(url, init);
      return json(404, { error: { message: `unexpected ${href}` } });
    }
    const c: Call = { url: href, method: init.method || "GET", body: String(init.body ?? "") };
    fake.calls.push(c);
    const failed = fake.fail?.(c);
    if (failed) return failed;
    const u = new URL(c.url);
    const path = u.pathname.replace("/v4/spreadsheets/", "");
    const [rawId, rest] = [path.split("/")[0].split(":")[0], path.slice(path.indexOf("/") + 1)];
    if (decodeURIComponent(rawId) !== SHEET_ID) return json(404, { error: { message: "Requested entity was not found." } });

    if (c.method === "GET" && !path.includes("/")) return json(200, { properties: { title: fake.title }, sheets: Object.keys(fake.tabs).map((t, i) => ({ properties: { sheetId: i, title: t } })) });

    if (c.method === "GET" && rest.startsWith("values/")) {
      const r = parseA1(decodeURIComponent(rest.slice("values/".length)));
      const rows = fake.tabs[r.tab];
      if (!rows) return json(400, { error: { message: `Unable to parse range: ${r.tab}` } });
      return json(200, { values: trimmed(rows.slice(r.row - 1, r.endRow)) });
    }

    if (c.method === "POST" && rest.startsWith("values/") && rest.includes(":append")) {
      const r = parseA1(decodeURIComponent(rest.slice("values/".length).split(":append")[0]));
      const rows = fake.tabs[r.tab];
      const body = JSON.parse(c.body) as { values: string[][] };
      let last = rows.length;
      while (last > 0 && !(rows[last - 1] || []).some((v) => v)) last--;
      rows.splice(last, 0, ...body.values);
      return json(200, { updates: { updatedRows: 1 } });
    }

    if (c.method === "POST" && path.endsWith("values:batchUpdate")) {
      const body = JSON.parse(c.body) as { data: { range: string; values: string[][] }[] };
      for (const d of body.data) {
        const r = parseA1(d.range);
        const rows = fake.tabs[r.tab];
        while (rows.length < r.row) rows.push([]);
        const row = (rows[r.row - 1] ||= []);
        while (row.length <= r.col) row.push("");
        row[r.col] = d.values[0][0];
      }
      return json(200, {});
    }
    return json(404, { error: { message: `no route for ${c.method} ${c.url}` } });
  });
}

export function connectSheets(f: { assistantId: string; owner: { id: string } }, email = "owner@bakery.in") {
  return saveGoogleConnection({
    assistantId: f.assistantId,
    userId: f.owner.id,
    email,
    purpose: "sheets",
    tokens: { access_token: "at-sheets", refresh_token: "rt-sheets", expires_in: 3600, scope: "https://www.googleapis.com/auth/drive.file" },
  });
}

export function ordersInput(connectionId: string, over: Partial<MappingInput> = {}): MappingInput {
  return {
    connection_id: connectionId,
    spreadsheet_id: SHEET_ID,
    sheet_title: "Orders",
    header_row: 1,
    record_noun: "order",
    key_column: "Order ID",
    identity_column: "Phone",
    ref_column: "Filewell ref",
    columns: [
      { header: "Order ID", access: "ro", type: "text" },
      { header: "Customer", access: "ro", type: "text" },
      { header: "Item", access: "rw", type: "text", required: true, description: "What was ordered" },
      { header: "Status", access: "ro", type: "text" },
      { header: "Delivery address", access: "rw", type: "text" },
      { header: "Internal note", access: "hidden", type: "text" },
    ],
    allow_add: true,
    allow_update: true,
    ...over,
  };
}

export async function mapOrders(f: { assistantId: string; owner: { id: string } }, connectionId: string, over: Partial<MappingInput> = {}): Promise<SheetMapping> {
  return saveMapping(f.assistantId, f.owner.id, ordersInput(connectionId, over));
}

export const assistantRow = (id: string) => db().prepare("SELECT * FROM assistants WHERE id = ?").get(id) as Assistant;

/** Sheets tools offered on a channel (the registry's channel filter applied), by model-facing name. */
export function sheetTools(assistantId: string, channel: "whatsapp" | "widget" | "app" = "whatsapp"): Record<string, ToolMeta> {
  return Object.fromEntries(
    sheetsProvider
      .listTools({ assistant: assistantRow(assistantId), channel })
      .filter((t) => !t.channels || t.channels.includes(channel))
      .map((t) => [t.name, t]),
  );
}

export function newTurn(): TurnState {
  return { turnId: "trn_test", evidence: [], customerEvidence: [], activity: [], proposed: null, ended: false, handoff: false, emit: () => {} };
}
