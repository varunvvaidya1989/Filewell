import "server-only";
import crypto from "node:crypto";
import { z } from "zod";
import { db, now, type SheetColumn, type SheetMapping } from "@/lib/db";
import { raiseAlert, resolveAlert } from "@/lib/alerts";
import { sanitize } from "../../policy";
import { normalizePhone } from "../scheduler/store";

/**
 * A Google Sheets tab as records (Phase 3): which columns the assistant may see or change, and the
 * tool input schemas built from them. Pure logic plus the mapping's own status; no network here.
 *
 * Column access (§6.3):
 *  - hidden: never leaves Filewell (dropped before a result is made, not left for the model to ignore);
 *  - ro: read only; its text is the business's, so it can back up a reply and the leak check;
 *  - rw: the assistant may write it when add/update is on; a customer may have written it, so its text
 *    is evidence for the output check only.
 * The phone (identity) and ref columns are filled by Filewell, never by the model.
 */

/** Longest cell text handed to the model. */
export const MAX_CELL = 500;
/** Most records one lookup returns. */
export const MAX_RECORDS = 10;
export const MAX_MAPPINGS = 5;
export const MAX_MAPPED_COLUMNS = 30;

export function parseColumns(m: Pick<SheetMapping, "columns_json">): SheetColumn[] {
  try {
    const v = JSON.parse(m.columns_json) as unknown;
    return Array.isArray(v) ? (v as SheetColumn[]) : [];
  } catch {
    return [];
  }
}

const norm = (h: string) => h.replace(/\s+/g, " ").trim();

/** Headings up to the last non-empty one, whitespace tidied. */
export function trimHeaders(headers: string[]): string[] {
  const out = headers.map((h) => norm(String(h ?? "")));
  while (out.length && !out[out.length - 1]) out.pop();
  return out;
}

/** sha256 of the heading row: renaming, adding or moving a column changes it. */
export function headerFingerprint(headers: string[]): string {
  return crypto.createHash("sha256").update(JSON.stringify(trimHeaders(headers))).digest("hex");
}

/** 'Order status' → 'order_status'; unique within the mapping. */
export function fieldName(header: string, used: Set<string>): string {
  let base = norm(header)
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^\w\s]/g, " ")
    .trim()
    .replace(/\s+/g, "_")
    .replace(/[^a-z0-9_]/g, "")
    .slice(0, 40);
  if (!base || !/^[a-z]/.test(base)) base = `col_${base}`.slice(0, 40);
  // Names the tools use for themselves.
  if (["key", "query", "phone"].includes(base)) base = `${base}_value`;
  let name = base;
  for (let i = 2; used.has(name); i++) name = `${base}_${i}`;
  used.add(name);
  return name;
}

/** 'Order' → 'order'; used in tool names (find_order). */
export function nounSlug(noun: string): string {
  const s = noun
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40);
  return /^[a-z]/.test(s) ? s : "record";
}

export const clipCell = (s: string) => {
  const t = s.trim();
  return t.length > MAX_CELL ? `${t.slice(0, MAX_CELL - 1)}…` : t;
};

/** Order ids as customers say them: case, spaces and a leading '#' don't matter. */
export const sameKey = (cell: string, key: string) => {
  const a = cell.trim().replace(/^#/, "").replace(/\s+/g, "").toLowerCase();
  const b = key.trim().replace(/^#/, "").replace(/\s+/g, "").toLowerCase();
  return a !== "" && a === b;
};

/** A phone cell in any common format ('+91 98765 43210', '098765 43210', '9876543210') against a normalised number. */
export const samePhone = (cell: string, phone: string) => {
  const p = normalizePhone(cell);
  return p !== null && p === normalizePhone(phone);
};

/** Every word of the query appears somewhere in the text (case-insensitive). */
export function matchesQuery(text: string, query: string): boolean {
  const hay = text.toLowerCase();
  const words = query.toLowerCase().split(/\s+/).map((w) => w.replace(/^#/, "")).filter((w) => w.length > 0);
  return words.length > 0 && words.every((w) => hay.includes(w));
}

/** Where each mapped heading is in the sheet now, or the headings that are missing. */
export function indexColumns(headers: string[], names: string[]): { index: Map<string, number>; missing: string[] } {
  const trimmed = trimHeaders(headers);
  const index = new Map<string, number>();
  const missing: string[] = [];
  for (const n of names) {
    const i = trimmed.indexOf(norm(n));
    if (i < 0) missing.push(n);
    else index.set(n, i);
  }
  return { index, missing };
}

/** Columns the model may see in results (ro + rw), never the phone, ref or hidden columns. */
export function visibleColumns(m: SheetMapping, cols = parseColumns(m)): SheetColumn[] {
  return cols.filter((c) => c.access !== "hidden" && c.header !== m.identity_column && c.header !== m.ref_column);
}

/** Columns the assistant may write: rw, and never the key (it identifies the row), phone or ref columns. */
export function writableColumns(m: SheetMapping, cols = parseColumns(m), o: { forUpdate: boolean }): SheetColumn[] {
  return cols.filter(
    (c) => c.access === "rw" && c.header !== m.identity_column && c.header !== m.ref_column && !(o.forUpdate && c.header === m.key_column),
  );
}

// ---------------------------------------------------------------------------
// Tool input schemas
// ---------------------------------------------------------------------------

const isoDate = /^\d{4}-\d{2}-\d{2}$/;

function valueSchema(c: SheetColumn) {
  const meta = { title: c.header };
  const desc = c.description?.trim() ? c.description.trim().slice(0, 200) : undefined;
  let s: z.ZodType;
  if (c.type === "number") s = z.number().describe(desc || c.header).meta(meta);
  else if (c.type === "date") s = z.string().trim().regex(isoDate, "Use YYYY-MM-DD").describe(desc ? `${desc} (YYYY-MM-DD)` : "YYYY-MM-DD").meta({ ...meta, format: "date" });
  else if (c.type === "enum" && c.enum?.length) s = z.enum(c.enum as [string, ...string[]]).describe(desc || c.header).meta(meta);
  else if (c.type === "phone") s = z.string().trim().min(6).max(20).describe(desc || "Phone number").meta({ ...meta, "x-filewell-format": "phone" });
  else s = z.string().trim().min(1).max(MAX_CELL).describe(desc || c.header).meta(meta);
  return s;
}

export function findInput(m: SheetMapping) {
  return z.object({
    ...(m.key_column ? { key: z.string().trim().min(1).max(100).optional().describe(`${m.key_column}, exactly as the customer gives it`) } : {}),
    query: z.string().trim().max(200).optional().describe("Words to look for in the records (e.g. a name, item or class), from the customer's question"),
  });
}

export function verifyInput(m: SheetMapping) {
  return z.object({
    key: z.string().trim().min(1).max(100).describe(`The ${m.key_column}`).meta({ title: m.key_column || "Reference" }),
    phone: z.string().trim().min(6).max(20).describe(`Phone number on that ${m.record_noun}`).meta({ title: "Phone", "x-filewell-format": "phone" }),
  });
}

export function addInput(m: SheetMapping, cols = parseColumns(m)) {
  const shape: Record<string, z.ZodType> = {};
  for (const c of writableColumns(m, cols, { forUpdate: false })) shape[c.field] = c.required ? valueSchema(c) : valueSchema(c).optional();
  if (m.identity_column)
    shape.phone = z
      .string()
      .trim()
      .max(20)
      .optional()
      .describe("Customer's phone number. Leave out if the customer's phone is already verified.")
      .meta({ title: "Phone", "x-filewell-format": "phone" });
  return z.object(shape);
}

export function updateInput(m: SheetMapping, cols = parseColumns(m)) {
  const shape: Record<string, z.ZodType> = {
    key: z.string().trim().min(1).max(100).describe(`${m.key_column} of the ${m.record_noun} to change`).meta({ title: m.key_column || "Reference" }),
  };
  for (const c of writableColumns(m, cols, { forUpdate: true })) shape[c.field] = valueSchema(c).optional();
  return z.object(shape);
}

/**
 * A validated input value as it goes into the cell: invisible characters stripped (as on the way
 * out), numbers as plain text, phones normalised.
 */
export function cellValue(c: SheetColumn, v: unknown): string {
  if (v === undefined || v === null) return "";
  const s = String(sanitize(String(v))).trim();
  if (c.type === "phone") {
    const p = normalizePhone(s);
    return p ? `+${p}` : s;
  }
  return s.slice(0, MAX_CELL);
}

// ---------------------------------------------------------------------------
// Mapping status
// ---------------------------------------------------------------------------

export function getMapping(assistantId: string, id: string): SheetMapping | null {
  return (db().prepare("SELECT * FROM sheet_mappings WHERE id = ? AND assistant_id = ?").get(id, assistantId) as SheetMapping | undefined) || null;
}

export function listMappings(assistantId: string): SheetMapping[] {
  return db().prepare("SELECT * FROM sheet_mappings WHERE assistant_id = ? ORDER BY created_at, rowid").all(assistantId) as SheetMapping[];
}

/** Takes a mapping's tools offline until the owner looks at it again (alerting them), or brings it back. */
export function setMappingStatus(m: SheetMapping, status: SheetMapping["status"], reason: string | null) {
  const t = now();
  db()
    .prepare("UPDATE sheet_mappings SET status = ?, status_reason = ?, last_validated_at = ?, updated_at = ? WHERE id = ? AND assistant_id = ?")
    .run(status, reason, t, t, m.id, m.assistant_id);
  const key = `sheet:${m.id}`;
  if (status === "active") resolveAlert(key);
  else
    raiseAlert({
      assistantId: m.assistant_id,
      connectionId: m.connection_id,
      kind: "sheet_review",
      dedupeKey: key,
      message: `The ${m.record_noun} sheet "${m.sheet_title}" needs a look: ${reason || "it changed"}. The assistant won't use it until you check it in Records.`,
    });
}
