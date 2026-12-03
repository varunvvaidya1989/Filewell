import "server-only";
import { db, type Assistant, type SheetColumn, type SheetMapping } from "@/lib/db";
import { getConnectionFor, usable } from "@/lib/connections";
import { maskPhone } from "../../confirm-card";
import type { Channel, Prepared, ToolFailure, ToolMeta, ToolOutcome, ToolProvider } from "../../types";
import { normalizePhone } from "../scheduler/store";
import { appendRow, readRows, SheetsError, updateCells } from "./google-sheets";
import {
  addInput,
  cellValue,
  clipCell,
  findInput,
  headerFingerprint,
  indexColumns,
  listMappings,
  matchesQuery,
  MAX_RECORDS,
  nounSlug,
  parseColumns,
  sameKey,
  samePhone,
  setMappingStatus,
  updateInput,
  verifyInput,
  visibleColumns,
  writableColumns,
} from "./mapping";

/**
 * Google Sheets records as tools (docs/design/agentic-assistant.md §4.2, Phase 3). For each sheet the
 * owner mapped: find_<noun> (read), verify_<noun> (website identity), and, when the owner allowed it,
 * add_<noun> / update_<noun> (confirmed writes). The spreadsheet id is baked into the tool and is
 * never a parameter; a sheet with a phone column only ever shows or changes the verified customer's rows.
 */

type Kind = "find_row" | "verify" | "add_row" | "update_row";
const KINDS: Kind[] = ["find_row", "verify", "add_row", "update_row"];

const base = { provider: "sheets" as const, timeoutMs: 15_000, maxResultChars: 5_000 };
const fail = (code: ToolFailure["code"], message: string): ToolFailure => ({ ok: false, code, message });

/** Mappings whose tools can be offered now: active, on a usable Sheets connection. */
function liveMappings(assistantId: string): SheetMapping[] {
  return listMappings(assistantId).filter((m) => {
    if (m.status !== "active") return false;
    const c = getConnectionFor(assistantId, m.connection_id, "sheets");
    return Boolean(c && usable(c.status));
  });
}

/** Tool name stems, unique across the assistant's sheets ('order', 'order_2'). */
function stems(mappings: SheetMapping[]): Map<string, string> {
  const used = new Set<string>();
  const out = new Map<string, string>();
  for (const m of listMappingsSorted(mappings)) {
    const s = nounSlug(m.record_noun);
    let name = s;
    for (let i = 2; used.has(name); i++) name = `${s}_${i}`;
    used.add(name);
    out.set(m.id, name);
  }
  return out;
}
const listMappingsSorted = (ms: SheetMapping[]) => [...ms].sort((a, b) => a.created_at - b.created_at || (a.id < b.id ? -1 : 1));

const fieldLine = (c: SheetColumn) => `${c.field}${c.field !== c.header ? ` ("${c.header}")` : ""}${c.description ? `: ${c.description.slice(0, 120)}` : ""}`;

function metasFor(m: SheetMapping, stem: string): ToolMeta[] {
  const cols = parseColumns(m);
  const noun = m.record_noun;
  const fields = visibleColumns(m, cols).map(fieldLine).join("; ");
  const fieldText = fields.length > 900 ? `${fields.slice(0, 900)}…` : fields;
  const own = Boolean(m.identity_column);
  const key = (k: Kind) => `sheets.${m.id}.${k}`;
  const out: ToolMeta[] = [
    {
      ...base,
      key: key("find_row"),
      name: `find_${stem}`,
      title: `Looking up your ${noun}`,
      description: [
        `Look up ${noun}s in the business's records.`,
        own ? `Only the verified customer's own ${noun}s are returned.` : "",
        `Fields: ${fieldText}.`,
        m.key_column ? `Search by key (${m.key_column}) when the customer gives it; otherwise use query with words from their question.` : "Use query with words from the customer's question.",
        `Answer only from what this returns. If nothing matches, say so and offer the team.`,
      ]
        .filter(Boolean)
        .join(" "),
      input: findInput(m),
      kind: "read",
      risk: "low",
      confirm: false,
      needsIdentity: own ? "customer" : "none",
      maxCallsPerConversation: 20,
    },
  ];
  if (m.key_column && m.identity_column)
    out.push({
      ...base,
      key: key("verify"),
      name: `verify_${stem}`,
      title: `Checking your ${noun}`,
      description: `On the website, confirm who the customer is from their ${m.key_column} plus the phone number on that ${noun}. Needed before looking up or changing their ${noun}s.`,
      input: verifyInput(m),
      kind: "read",
      risk: "low",
      confirm: false,
      needsIdentity: "none",
      maxCallsPerConversation: 5,
      channels: ["widget", "app"],
    });
  if (m.allow_add && m.ref_column && writableColumns(m, cols, { forUpdate: false }).length)
    out.push({
      ...base,
      key: key("add_row"),
      name: `add_${stem}`,
      title: `Add ${noun}`,
      description: `Add a new ${noun} to the business's records.${m.identity_column ? " Needs the customer's phone number unless it's already verified." : ""} The customer then sees a confirmation card; nothing is saved until they confirm, so don't first ask "shall I save it?".`,
      input: addInput(m, cols),
      kind: "write",
      risk: "high",
      confirm: true,
      needsIdentity: "none",
      maxCallsPerConversation: 3,
    });
  if (m.allow_update && m.key_column && m.identity_column && writableColumns(m, cols, { forUpdate: true }).length)
    out.push({
      ...base,
      key: key("update_row"),
      name: `update_${stem}`,
      title: `Update ${noun}`,
      description: `Change details of one of the verified customer's ${noun}s, found by its ${m.key_column}. Send only the fields that change. The customer confirms on a card.`,
      input: updateInput(m, cols),
      kind: "write",
      risk: "high",
      confirm: true,
      needsIdentity: "customer",
      maxCallsPerConversation: 3,
    });
  return out;
}

/** Which mapping and tool a key like 'sheets.shm_x.find_row' names. */
function parseKey(assistantId: string, key: string): { m: SheetMapping; kind: Kind } | null {
  const [p, id, kind] = key.split(".");
  if (p !== "sheets" || !KINDS.includes(kind as Kind)) return null;
  const m = listMappings(assistantId).find((x) => x.id === id);
  return m ? { m, kind: kind as Kind } : null;
}

type Row = { number: number; cells: string[] };
type Loaded = { rows: Row[]; col: (header: string | null | undefined) => number };

/**
 * Reads the tab and checks its headings still match what the owner approved. A change, or a sheet
 * that can't be opened any more, takes the mapping offline and alerts the owner.
 */
async function load(m: SheetMapping): Promise<Loaded | ToolFailure> {
  let values: string[][];
  try {
    values = await readRows({ assistantId: m.assistant_id, connectionId: m.connection_id }, m.spreadsheet_id, m.sheet_title, m.header_row);
  } catch (e) {
    return sheetFailure(m, e);
  }
  const headers = values[0] || [];
  if (headerFingerprint(headers) !== m.header_fingerprint) {
    setMappingStatus(m, "needs_review", "its column headings changed");
    return fail("unavailable", `The ${m.record_noun} records can't be checked right now. Offer to pass the question to the team.`);
  }
  const names = parseColumns(m).map((c) => c.header);
  const { index } = indexColumns(headers, [...names, m.identity_column, m.ref_column, m.key_column].filter((x): x is string => Boolean(x)));
  const rows = values
    .slice(1)
    .map((cells, i) => ({ number: m.header_row + 1 + i, cells }))
    .filter((r) => r.cells.some((c) => c.trim() !== ""));
  return { rows, col: (h) => (h ? (index.get(h) ?? -1) : -1) };
}

function sheetFailure(m: SheetMapping, e: unknown): ToolFailure {
  if (e instanceof SheetsError) {
    if (e.status === 403 || e.status === 404 || e.status === 400) setMappingStatus(m, "needs_review", "the spreadsheet or tab can't be opened (deleted, renamed or no longer shared)");
    return fail("unavailable", `The ${m.record_noun} records can't be checked right now. Offer to pass the question to the team.`);
  }
  throw e;
}

const cell = (r: Row, i: number) => (i >= 0 ? (r.cells[i] ?? "") : "");

/** Rows that belong to this phone (all rows when the sheet has no phone column). */
function ownRows(m: SheetMapping, l: Loaded, phone: string | null): Row[] {
  if (!m.identity_column) return l.rows;
  if (!phone) return [];
  const i = l.col(m.identity_column);
  return l.rows.filter((r) => samePhone(cell(r, i), phone));
}

/** A record as the model sees it: visible columns only, each value capped. */
function record(l: Loaded, r: Row, cols: SheetColumn[]) {
  const out: Record<string, string> = {};
  for (const c of cols) {
    const v = clipCell(cell(r, l.col(c.header)));
    if (v) out[c.field] = v;
  }
  return out;
}

/** Evidence text: read-only values may back up a reply and the leak check; customer-writable ones only the output check. */
function evidence(m: SheetMapping, records: Record<string, string>[], cols: SheetColumn[]) {
  const by = (access: SheetColumn["access"]) =>
    records
      .map((rec) =>
        cols
          .filter((c) => c.access === access && rec[c.field])
          .map((c) => `${c.header}: ${rec[c.field]}`)
          .join("; "),
      )
      .filter(Boolean)
      .map((s) => `${m.record_noun}: ${s}`)
      .join(". ");
  return { text: by("ro"), customerText: by("rw") };
}

type AddState = { values: Record<string, string>; phone: string | null };
type UpdateState = { key: string; phone: string; changes: Record<string, string> };

function inputValues(m: SheetMapping, cols: SheetColumn[], input: Record<string, unknown>) {
  const out: { col: SheetColumn; value: string }[] = [];
  for (const c of cols) if (input[c.field] !== undefined && input[c.field] !== "") out.push({ col: c, value: cellValue(c, input[c.field]) });
  return out;
}

const fieldValue = (c: SheetColumn, v: string) => (c.type === "phone" ? maskPhone(v) : v.length > 80 ? `${v.slice(0, 79)}…` : v);

export const sheetsProvider: ToolProvider = {
  id: "sheets",

  listTools({ assistant }: { assistant: Assistant; channel: Channel }) {
    const live = liveMappings(assistant.id);
    if (!live.length) return [];
    const names = stems(listMappings(assistant.id));
    return live.flatMap((m) => metasFor(m, names.get(m.id) || nounSlug(m.record_noun)));
  },

  notes({ assistant }) {
    const live = new Set(liveMappings(assistant.id).map((m) => m.id));
    const down = [...new Set(listMappings(assistant.id).filter((m) => !live.has(m.id)).map((m) => m.record_noun))];
    return down.map((noun) => `Looking up ${noun}s is unavailable right now. Don't guess ${noun} details: offer to pass the question to the team.`);
  },

  async execute(meta, input, ctx): Promise<ToolOutcome> {
    const t = parseKey(ctx.assistant.id, meta.key);
    if (!t || t.m.status !== "active") return fail("unavailable", "These records aren't available.");
    const { m } = t;
    const cols = parseColumns(m);

    if (t.kind === "find_row") {
      const i = input as { key?: string; query?: string };
      if (!m.identity_column && !i.key && !i.query) return fail("invalid_input", `Ask what they're looking for${m.key_column ? ` (for example the ${m.key_column})` : ""}, then search with it.`);
      if (m.identity_column && !ctx.identity) return fail("identity_required", "Verify the customer first.");
      const l = await load(m);
      if ("ok" in l) return l;
      const shown = visibleColumns(m, cols);
      let rows = ownRows(m, l, ctx.identity?.phone ?? null);
      if (i.key) {
        const k = l.col(m.key_column);
        rows = rows.filter((r) => sameKey(cell(r, k), i.key!));
      }
      if (i.query) {
        // Searched over the columns the model may see, so a hidden column can't be probed.
        const idx = shown.map((c) => l.col(c.header));
        rows = rows.filter((r) => matchesQuery(idx.map((x) => cell(r, x)).join("   "), i.query!));
      }
      const records = rows.slice(0, MAX_RECORDS).map((r) => record(l, r, shown));
      const data: Record<string, unknown> = { [`${nounSlug(m.record_noun)}s`]: records, count: rows.length };
      if (rows.length > MAX_RECORDS) data.note = `Only the first ${MAX_RECORDS} are listed. Ask the customer to narrow it down.`;
      if (!rows.length) data.note = `No matching ${m.record_noun}.`;
      const ev = evidence(m, records, shown);
      return { ok: true, data, text: rows.length ? ev.text : `No matching ${m.record_noun} found`, customerText: ev.customerText || undefined };
    }

    if (t.kind === "verify") {
      const i = input as { key: string; phone: string };
      const phone = normalizePhone(i.phone);
      const l = await load(m);
      if ("ok" in l) return l;
      const k = l.col(m.key_column);
      const match = phone ? ownRows(m, l, phone).find((r) => sameKey(cell(r, k), i.key)) : undefined;
      // Wrong key and wrong phone look the same, so neither can be probed.
      if (!match || !phone) return fail("not_found", `That ${m.key_column} and phone number don't match a ${m.record_noun}. Ask the customer to check both.`);
      db().prepare("UPDATE conversations SET verified_phone = ?, verified_via = 'record_ref' WHERE id = ?").run(phone, ctx.conversation.id);
      return { ok: true, data: { verified: true }, text: "" };
    }

    return fail("not_found", "Unknown tool");
  },

  async prepare(meta, input, ctx): Promise<Prepared | ToolFailure> {
    const t = parseKey(ctx.assistant.id, meta.key);
    if (!t || t.m.status !== "active") return fail("unavailable", "These records aren't available.");
    const { m } = t;
    const cols = parseColumns(m);

    if (t.kind === "add_row") {
      const values = inputValues(m, writableColumns(m, cols, { forUpdate: false }), input);
      if (!values.length) return fail("invalid_input", `Ask the customer for the ${m.record_noun} details first.`);
      // The verified number always wins over one typed into the chat.
      const phone = m.identity_column ? (ctx.identity?.phone ?? normalizePhone(input.phone as string | undefined)) : null;
      if (m.identity_column && !phone) return fail("invalid_input", "Ask the customer for their phone number first.");
      const l = await load(m);
      if ("ok" in l) return l;
      const keyValue = values.find((v) => v.col.header === m.key_column)?.value;
      if (keyValue && l.rows.some((r) => sameKey(cell(r, l.col(m.key_column)), keyValue)))
        return fail("conflict", `A ${m.record_noun} with that ${m.key_column} already exists.`);
      const fields = values.map((v) => ({ label: v.col.header, value: fieldValue(v.col, v.value) }));
      if (phone) fields.push({ label: m.identity_column!, value: maskPhone(phone) });
      return {
        card: { title: `Add ${m.record_noun}`, fields },
        state: { values: Object.fromEntries(values.map((v) => [v.col.header, v.value])), phone } satisfies AddState,
      };
    }

    if (t.kind === "update_row") {
      if (!ctx.identity) return fail("identity_required", "Verify the customer first.");
      const key = String(input.key || "");
      const changes = inputValues(m, writableColumns(m, cols, { forUpdate: true }), input);
      if (!changes.length) return fail("invalid_input", "Say which details should change.");
      const l = await load(m);
      if ("ok" in l) return l;
      const k = l.col(m.key_column);
      const row = ownRows(m, l, ctx.identity.phone).find((r) => sameKey(cell(r, k), key));
      // Someone else's row and no row look the same.
      if (!row) return fail("not_found", `No ${m.record_noun} with that ${m.key_column} for this customer.`);
      const keyValue = cell(row, k).trim();
      const fields = changes.map((c) => {
        const old = cell(row, l.col(c.col.header)).trim();
        return { label: c.col.header, value: old ? `${fieldValue(c.col, old)} → ${fieldValue(c.col, c.value)}` : fieldValue(c.col, c.value) };
      });
      return {
        card: { title: `Update ${m.record_noun} ${keyValue}`.slice(0, 120), fields },
        state: { key: keyValue, phone: ctx.identity.phone, changes: Object.fromEntries(changes.map((c) => [c.col.header, c.value])) } satisfies UpdateState,
      };
    }
    return fail("not_found", "Unknown tool");
  },

  async commit(meta, _input, prepared, ctx): Promise<ToolOutcome> {
    const t = parseKey(ctx.assistant.id, meta.key);
    if (!t) return fail("unavailable", "These records aren't available any more.");
    const { m } = t;
    const ref = { assistantId: m.assistant_id, connectionId: m.connection_id };
    const noun = m.record_noun;
    // Dashboard playground: nothing is written to the sheet (§6.2).
    const test = ctx.playground;

    try {
      if (t.kind === "add_row") {
        const s = prepared as AddState;
        if (test) return { ok: true, data: { status: "added", test: true }, text: `[test] Added a new ${noun} (not written to the sheet)` };
        const l = await load(m);
        if ("ok" in l) return l;
        const refCol = l.col(m.ref_column);
        // A retried commit finds its own confirmation id and doesn't add the row twice.
        if (refCol >= 0 && l.rows.some((r) => cell(r, refCol).trim() === ctx.idempotencyKey))
          return { ok: true, data: { status: "added" }, text: `Added a new ${noun}` };
        const width = Math.max(...[...Object.keys(s.values), m.identity_column, m.ref_column].map((h) => l.col(h))) + 1;
        const row = Array.from({ length: Math.max(width, 1) }, () => "");
        for (const [header, value] of Object.entries(s.values)) if (l.col(header) >= 0) row[l.col(header)] = value;
        if (s.phone && l.col(m.identity_column) >= 0) row[l.col(m.identity_column)] = `+${s.phone}`;
        if (refCol >= 0) row[refCol] = ctx.idempotencyKey || "";
        await appendRow(ref, m.spreadsheet_id, m.sheet_title, m.header_row, row);
        const keyValue = m.key_column ? s.values[m.key_column] : undefined;
        return { ok: true, data: { status: "added", ...(keyValue ? { key: keyValue } : {}) }, text: `Added a new ${noun}${keyValue ? ` (${m.key_column} ${keyValue})` : ""}` };
      }

      if (t.kind === "update_row") {
        const s = prepared as UpdateState;
        const changed = Object.keys(s.changes).join(", ");
        if (test) return { ok: true, data: { status: "updated", key: s.key, test: true }, text: `[test] Updated ${noun} ${s.key}: ${changed} (not written to the sheet)` };
        const l = await load(m);
        if ("ok" in l) return l;
        const k = l.col(m.key_column);
        // Found again by key and phone: rows may have moved since the card was shown.
        const row = ownRows(m, l, s.phone).find((r) => sameKey(cell(r, k), s.key));
        if (!row) return fail("not_found", `That ${noun} can't be found any more. Offer the team.`);
        const cells = Object.entries(s.changes)
          .map(([header, value]) => ({ row: row.number, col: l.col(header), value }))
          .filter((c) => c.col >= 0);
        await updateCells(ref, m.spreadsheet_id, m.sheet_title, cells);
        return { ok: true, data: { status: "updated", key: s.key }, text: `Updated ${noun} ${s.key}: ${changed}` };
      }
    } catch (e) {
      return sheetFailure(m, e);
    }
    return fail("not_found", "Unknown tool");
  },
};

/** For tests and the health check: tool keys of one mapping. */
export const sheetToolKey = (mappingId: string, kind: Kind) => `sheets.${mappingId}.${kind}`;
