/**
 * Sheets mapping (Phase 3): tool schemas from column access, hidden columns, heading changes,
 * the owner's save rules, and keeping Sheets and calendar sign-ins apart.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { vi } from "vitest";
import { z } from "zod";
import { db, type SheetMapping } from "@/lib/db";
import { getConnectionFor, listConnections, setStatus } from "@/lib/connections";
import { sheetsProvider } from "@/lib/agent/providers/sheets";
import { fieldName, getMapping, headerFingerprint, nounSlug } from "@/lib/agent/providers/sheets/mapping";
import { availableTools, providerNotes } from "@/lib/agent/registry";
import { HANDLERS } from "@/lib/jobs/handlers";
import { pickerToken, recordsSetup, saveMapping } from "@/lib/sheets-admin";
import { saveGoogleConnection } from "@/lib/connections";
import { seed } from "./helpers";
import { toolCtx } from "./scheduler-helpers";
import { ASHA, assistantRow, connectSheets, fake, installFakeSheets, mapOrders, ordersInput, sheetTools } from "./sheets-helpers";

let f: ReturnType<typeof seed>;
let conId: string;
let m: SheetMapping;

beforeEach(async () => {
  installFakeSheets();
  f = seed();
  db().prepare("UPDATE assistants SET mode = 'agentic' WHERE id = ?").run(f.assistantId);
  conId = connectSheets(f).id;
  m = await mapOrders(f, conId);
});
afterEach(() => vi.unstubAllGlobals());

const props = (schema: z.ZodObject) => Object.keys((z.toJSONSchema(schema) as { properties?: object }).properties || {}).sort();
const ctx = (o: Parameters<typeof toolCtx>[2] = {}) => toolCtx(f.assistantId, f.whatsappConv, { phone: ASHA, now: Date.now(), ...o });

describe("tool schemas", () => {
  it("offers find, add and update tools named after the record, and verify only on the website", () => {
    expect(Object.keys(sheetTools(f.assistantId, "whatsapp")).sort()).toEqual(["add_order", "find_order", "update_order"]);
    expect(Object.keys(sheetTools(f.assistantId, "widget")).sort()).toEqual(["add_order", "find_order", "update_order", "verify_order"]);
    // Through the registry too, with the stable keys the audit uses.
    const keys = availableTools(assistantRow(f.assistantId), "whatsapp").map((t) => t.meta.key);
    expect(keys).toContain(`sheets.${m.id}.find_row`);
    expect(keys).toContain(`sheets.${m.id}.add_row`);
  });

  it("add and update take only the columns the assistant may fill in; never the phone, reference or hidden columns", () => {
    const t = sheetTools(f.assistantId);
    expect(props(t.add_order.input)).toEqual(["delivery_address", "item", "phone"]);
    // Update finds the row by its id; the id itself can't be changed.
    expect(props(t.update_order.input)).toEqual(["delivery_address", "item", "key"]);
    expect(props(t.find_order.input)).toEqual(["key", "query"]);
    expect(JSON.stringify(z.toJSONSchema(t.add_order.input))).not.toMatch(/Internal note|Filewell ref/);
  });

  it("describes the visible columns (read-only and fill-in) but never hidden ones", () => {
    const d = sheetTools(f.assistantId).find_order.description;
    for (const field of ["order_id", "customer", "item", "status", "delivery_address"]) expect(d).toContain(field);
    expect(d).not.toMatch(/internal|Filewell ref|Phone/);
  });

  it("changes need confirmation and the right identity", () => {
    const t = sheetTools(f.assistantId, "widget");
    expect(t.add_order).toMatchObject({ kind: "write", risk: "high", confirm: true, needsIdentity: "none" });
    expect(t.update_order).toMatchObject({ kind: "write", risk: "high", confirm: true, needsIdentity: "customer" });
    expect(t.find_order).toMatchObject({ kind: "read", needsIdentity: "customer" });
    expect(t.verify_order).toMatchObject({ kind: "read", needsIdentity: "none", channels: ["widget", "app"] });
  });

  it("without add/update allowed, only lookups are offered; without a phone column, lookups are public", async () => {
    await saveMapping(f.assistantId, f.owner.id, ordersInput(conId, { allow_add: false, allow_update: false, identity_column: null }), m.id);
    const t = sheetTools(f.assistantId, "widget");
    expect(Object.keys(t)).toEqual(["find_order"]);
    expect(t.find_order.needsIdentity).toBe("none");
  });
});

describe("hidden columns", () => {
  it("never appear in results, and can't be searched for", async () => {
    const t = sheetTools(f.assistantId);
    const r = await sheetsProvider.execute(t.find_order, { key: "1042" }, ctx());
    expect(r.ok).toBe(true);
    const out = JSON.stringify(r);
    expect(out).toContain("Ready for pickup");
    expect(out).not.toMatch(/VIP|discount|Filewell ref|98765/);
    // A query for hidden text finds nothing.
    const q = await sheetsProvider.execute(t.find_order, { query: "VIP discount" }, ctx());
    expect(q).toMatchObject({ ok: true, data: { count: 0 } });
  });
});

describe("heading changes", () => {
  it("a renamed column takes the sheet's tools offline, alerts the owner, and leaves a note for the model", async () => {
    fake.tabs.Orders[0][4] = "Order status";
    const r = await sheetsProvider.execute(sheetTools(f.assistantId).find_order, { key: "1042" }, ctx());
    expect(r).toMatchObject({ ok: false, code: "unavailable" });
    expect(getMapping(f.assistantId, m.id)!.status).toBe("needs_review");
    expect(sheetTools(f.assistantId)).toEqual({});
    expect(providerNotes(assistantRow(f.assistantId), "whatsapp").join(" ")).toMatch(/Looking up orders is unavailable/);
    const alert = db().prepare("SELECT kind, message FROM owner_alerts WHERE dedupe_key = ? AND resolved_at IS NULL").get(`sheet:${m.id}`) as { kind: string; message: string };
    expect(alert.kind).toBe("sheet_review");
    // Saving the mapping again approves the new headings and brings it back.
    await saveMapping(f.assistantId, f.owner.id, ordersInput(conId, { columns: ordersInput(conId).columns.map((c) => (c.header === "Status" ? { ...c, header: "Order status" } : c)) }), m.id);
    expect(getMapping(f.assistantId, m.id)!.status).toBe("active");
    expect(Object.keys(sheetTools(f.assistantId))).toContain("find_order");
    expect(db().prepare("SELECT resolved_at FROM owner_alerts WHERE dedupe_key = ?").get(`sheet:${m.id}`)).toMatchObject({ resolved_at: expect.any(Number) });
  });

  it("the health check notices a heading change, and a deleted spreadsheet", async () => {
    const job = { id: 1 } as never;
    await HANDLERS.health_check.run({ connectionId: conId }, job);
    expect(getMapping(f.assistantId, m.id)!.status).toBe("active");
    fake.tabs.Orders[0].splice(2, 0, "New column");
    await HANDLERS.health_check.run({ connectionId: conId }, job);
    expect(getMapping(f.assistantId, m.id)).toMatchObject({ status: "needs_review", status_reason: "its column headings changed" });

    const m2 = await mapOrders(f, conId, { sheet_title: "Notes", record_noun: "note", key_column: null, identity_column: null, ref_column: null, allow_add: false, allow_update: false, columns: [{ header: "Note", access: "ro", type: "text" }] });
    fake.fail = (c) => (c.url.includes("values/") ? new Response(JSON.stringify({ error: { message: "The caller does not have permission" } }), { status: 403 }) : undefined);
    await HANDLERS.health_check.run({ connectionId: conId }, job);
    expect(getMapping(f.assistantId, m2.id)).toMatchObject({ status: "needs_review" });
    // A file problem is about the file, not the Google account.
    expect(getConnectionFor(f.assistantId, conId, "sheets")!.status).toBe("connected");
  });

  it("the fingerprint ignores trailing empty headings but not order", () => {
    expect(headerFingerprint(["A", "B", ""])).toBe(headerFingerprint(["A", " B "]));
    expect(headerFingerprint(["A", "B"])).not.toBe(headerFingerprint(["B", "A"]));
  });
});

describe("connection health", () => {
  it("a Sheets account that needs signing in again removes the tools and leaves a note", () => {
    setStatus(f.assistantId, conId, "needs_reconnect", "invalid_grant");
    expect(sheetTools(f.assistantId)).toEqual({});
    expect(providerNotes(assistantRow(f.assistantId), "widget").join(" ")).toMatch(/offer to pass the question to the team/);
  });
});

describe("saving a mapping", () => {
  const reject = (over: Parameters<typeof ordersInput>[1], msg: RegExp) => expect(saveMapping(f.assistantId, f.owner.id, ordersInput(conId, over), m.id)).rejects.toThrow(msg);

  it("checks the columns against the sheet as it is now", async () => {
    await reject({ columns: [{ header: "Colour", access: "ro", type: "text" }] }, /no column "Colour"/);
    await reject({ sheet_title: "Missing" }, /no tab called/);
    await reject({ key_column: "Phone" }, /must be different columns/);
  });

  it("adding rows needs a reference column; changing rows needs an id and a phone column", async () => {
    await reject({ ref_column: null }, /reference column/);
    await reject({ identity_column: null }, /id column and a phone column/);
    await reject({ key_column: null, allow_add: false }, /id column and a phone column/);
    await reject({ type: undefined, columns: [{ header: "Item", access: "rw", type: "enum" }] } as never, /allowed values/);
  });

  it("keeps field names stable when the mapping is edited", async () => {
    const again = await saveMapping(f.assistantId, f.owner.id, ordersInput(conId), m.id);
    expect(again.columns_json).toBe(m.columns_json);
  });

  it("can't use a calendar sign-in, and the calendar can't use a Sheets sign-in", async () => {
    const cal = saveGoogleConnection({ assistantId: f.assistantId, userId: f.owner.id, email: "owner@bakery.in", tokens: { access_token: "a", refresh_token: "r", expires_in: 3600 } });
    // Same Google account, two purposes: two separate connections.
    expect(cal.id).not.toBe(conId);
    await expect(mapOrders(f, cal.id)).rejects.toThrow(/Google Sheets connection not found/);
    expect(getConnectionFor(f.assistantId, conId, "calendar")).toBeNull();
    expect(listConnections(f.assistantId, "calendar").map((c) => c.id)).toEqual([cal.id]);
    expect(recordsSetup(f.assistantId, f.owner.id).connections.map((c) => c.id)).toEqual([conId]);
  });

  it("is limited to the assistant: another assistant can't map with this connection", async () => {
    const other = seed();
    await expect(mapOrders(other, conId)).rejects.toThrow(/not found/);
  });
});

describe("picker token", () => {
  it("only the person who connected the account gets one", async () => {
    process.env.GOOGLE_PICKER_API_KEY = "key";
    process.env.GOOGLE_PROJECT_NUMBER = "123";
    await expect(pickerToken(f.assistantId, conId, f.owner.id)).resolves.toMatchObject({ accessToken: "at-sheets", apiKey: "key", appId: "123" });
    await expect(pickerToken(f.assistantId, conId, "usr_someone_else")).rejects.toThrow(/Only the person who connected/);
    const cal = saveGoogleConnection({ assistantId: f.assistantId, userId: f.owner.id, email: "x@y.in", tokens: { access_token: "a", refresh_token: "r", expires_in: 3600 } });
    // A calendar token never goes to the browser.
    await expect(pickerToken(f.assistantId, cal.id, f.owner.id)).rejects.toThrow(/not found/);
  });
});

describe("names", () => {
  it("makes safe field and tool names", () => {
    const used = new Set<string>();
    expect(fieldName("Order status", used)).toBe("order_status");
    expect(fieldName("Order  Status!", used)).toBe("order_status_2");
    expect(fieldName("2nd phone", used)).toBe("col_2nd_phone");
    expect(fieldName("Phone", used)).toBe("phone_value");
    expect(nounSlug("Fee payment")).toBe("fee_payment");
    expect(nounSlug("123")).toBe("record");
  });

  it("two sheets with the same record name get distinct tool names", async () => {
    await mapOrders(f, conId, { sheet_title: "Notes", key_column: null, identity_column: null, ref_column: null, allow_add: false, allow_update: false, columns: [{ header: "Note", access: "ro", type: "text" }] });
    expect(Object.keys(sheetTools(f.assistantId)).sort()).toEqual(["add_order", "find_order", "find_order_2", "update_order"]);
  });
});
