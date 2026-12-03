/**
 * Sheets identity (Phase 3): a sheet with a phone column only ever shows or changes the verified
 * customer's rows, whatever format the phone is written in; on the website the customer verifies
 * with an id plus the phone on that row.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db, type SheetMapping } from "@/lib/db";
import { runTool } from "@/lib/agent/policy";
import { sheetsProvider } from "@/lib/agent/providers/sheets";
import { samePhone } from "@/lib/agent/providers/sheets/mapping";
import type { AgentEvent, Prepared } from "@/lib/agent/types";
import { seed } from "./helpers";
import { toolCtx } from "./scheduler-helpers";
import { ASHA, RAVI, connectSheets, fake, installFakeSheets, mapOrders, newTurn, sheetTools } from "./sheets-helpers";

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

const wa = (phone: string | null = ASHA) => toolCtx(f.assistantId, f.whatsappConv, { phone, now: Date.now() });
const web = () => toolCtx(f.assistantId, f.widgetConv, { phone: null, channel: "widget", now: Date.now() });
const ids = (r: { ok: boolean; data?: unknown }) => ((r as { data: { orders: { order_id: string }[] } }).data.orders || []).map((o) => o.order_id);

describe("phone formats", () => {
  it("matches +91, spaces, a leading 0 and bare 10-digit numbers", () => {
    for (const cell of ["+91 98765 43210", "098765 43210", "9876543210", "91-98765-43210", "0091 9876543210"]) expect(samePhone(cell, ASHA)).toBe(true);
    expect(samePhone("98765 43211", ASHA)).toBe(false);
    expect(samePhone("", ASHA)).toBe(false);
    expect(samePhone("n/a", ASHA)).toBe(false);
  });
});

describe("find", () => {
  it("returns only the verified customer's rows", async () => {
    const t = sheetTools(f.assistantId);
    expect(ids(await sheetsProvider.execute(t.find_order, {}, wa(ASHA)))).toEqual(["1042", "1044"]);
    expect(ids(await sheetsProvider.execute(t.find_order, {}, wa(RAVI)))).toEqual(["1043"]);
  });

  it("someone else's order id finds nothing, the same as an unknown id", async () => {
    const t = sheetTools(f.assistantId);
    const theirs = await sheetsProvider.execute(t.find_order, { key: "1043" }, wa(ASHA));
    const unknown = await sheetsProvider.execute(t.find_order, { key: "9999" }, wa(ASHA));
    expect(theirs).toEqual(unknown);
    expect(theirs).toMatchObject({ ok: true, data: { count: 0 } });
  });

  it("matches ids the way customers type them", async () => {
    const t = sheetTools(f.assistantId);
    expect(ids(await sheetsProvider.execute(t.find_order, { key: "#1042" }, wa()))).toEqual(["1042"]);
    expect(ids(await sheetsProvider.execute(t.find_order, { query: "cookies" }, wa()))).toEqual(["1044"]);
  });

  it("on the website, an unverified customer is asked to verify first (through the policy layer)", async () => {
    const events: AgentEvent[] = [];
    const turn = { ...newTurn(), emit: (e: AgentEvent) => events.push(e) };
    fake.calls = [];
    const r = await runTool(sheetTools(f.assistantId, "widget").find_order, sheetsProvider, { key: "1042" }, web(), Promise.resolve(), turn, "call_1");
    expect(r).toMatchObject({ status: "error", code: "identity_required" });
    expect(events).toContainEqual(expect.objectContaining({ type: "identity_request", method: "record_ref" }));
    // Nothing was read from the sheet.
    expect(fake.calls.filter((c) => c.url.includes("/values/"))).toHaveLength(0);
  });

  it("a sheet without a phone column needs something to search for (no dumping the whole sheet)", async () => {
    await mapOrders(f, conId, { sheet_title: "Notes", record_noun: "note", key_column: null, identity_column: null, ref_column: null, allow_add: false, allow_update: false, columns: [{ header: "Note", access: "ro", type: "text" }] });
    const r = await sheetsProvider.execute(sheetTools(f.assistantId, "widget").find_note, {}, web());
    expect(r).toMatchObject({ ok: false, code: "invalid_input" });
  });
});

describe("verify on the website", () => {
  it("an id plus the phone on that row verifies the customer; later tools in the turn see it", async () => {
    const t = sheetTools(f.assistantId, "widget");
    const turn = newTurn();
    const wrong = await runTool(t.verify_order, sheetsProvider, { key: "1042", phone: "98123 45678" }, web(), Promise.resolve(), turn, "c1");
    expect(wrong).toMatchObject({ status: "error", code: "not_found" });
    // Ravi's real number with Asha's order id is no better.
    const crossed = await runTool(t.verify_order, sheetsProvider, { key: "1042", phone: RAVI }, web(), Promise.resolve(), turn, "c2");
    expect(crossed).toMatchObject({ status: "error", code: "not_found" });
    expect(db().prepare("SELECT verified_phone FROM conversations WHERE id = ?").get(f.widgetConv)).toMatchObject({ verified_phone: null });

    const ok = await runTool(t.verify_order, sheetsProvider, { key: "1042", phone: "098765 43210" }, web(), Promise.resolve(), turn, "c3");
    expect(ok).toMatchObject({ status: "ok" });
    expect(db().prepare("SELECT verified_phone, verified_via FROM conversations WHERE id = ?").get(f.widgetConv)).toEqual({ verified_phone: ASHA, verified_via: "record_ref" });
    // Same turn, same (stale) context: the policy layer reads the identity again.
    const found = await runTool(t.find_order, sheetsProvider, {}, web(), Promise.resolve(), turn, "c4");
    expect(found).toMatchObject({ status: "ok", result: { count: 2 } });
  });
});

describe("update", () => {
  const t = () => sheetTools(f.assistantId);

  it("can't touch someone else's row", async () => {
    const r = await sheetsProvider.prepare!(t().update_order, { key: "1043", delivery_address: "Hacked St" }, wa(ASHA));
    expect(r).toMatchObject({ ok: false, code: "not_found" });
    expect(fake.calls.filter((c) => c.method === "POST")).toHaveLength(0);
  });

  it("shows old → new on the card, then changes only that cell of the customer's row", async () => {
    const p = (await sheetsProvider.prepare!(t().update_order, { key: "1042", delivery_address: "5 Park Street" }, wa())) as Prepared;
    expect(p.card).toMatchObject({ title: "Update order 1042", fields: [{ label: "Delivery address", value: "12 MG Road → 5 Park Street" }] });
    const r = await sheetsProvider.commit!(t().update_order, {}, p.state, { ...wa(), idempotencyKey: "cfm_1" });
    expect(r).toMatchObject({ ok: true, data: { status: "updated", key: "1042" } });
    expect(fake.tabs.Orders[1]).toEqual(["1042", "Asha", "+91 98765 43210", "Cake", "Ready for pickup", "5 Park Street", "VIP discount 20%", ""]);
    const batch = fake.calls.find((c) => c.url.includes("values:batchUpdate"))!;
    expect(JSON.parse(batch.body)).toMatchObject({ valueInputOption: "RAW", data: [{ range: "'Orders'!F2", values: [["5 Park Street"]] }] });
  });

  it("finds the row again at commit time if rows moved after the card was shown", async () => {
    const p = (await sheetsProvider.prepare!(t().update_order, { key: "1044", item: "Brownies" }, wa())) as Prepared;
    fake.tabs.Orders.splice(1, 0, ["1041", "Meera", "9000000000", "Pie", "New"]);
    await sheetsProvider.commit!(t().update_order, {}, p.state, { ...wa(), idempotencyKey: "cfm_2" });
    const row = fake.tabs.Orders.find((r) => r[0] === "1044")!;
    expect(row[3]).toBe("Brownies");
    expect(fake.tabs.Orders.find((r) => r[0] === "1041")![3]).toBe("Pie");
  });

  it("uses the phone verified when the card was made, even if the commit context has none", async () => {
    const p = (await sheetsProvider.prepare!(t().update_order, { key: "1042", item: "Big cake" }, wa())) as Prepared;
    const r = await sheetsProvider.commit!(t().update_order, {}, p.state, { ...wa(null), idempotencyKey: "cfm_3" });
    expect(r.ok).toBe(true);
    expect(fake.tabs.Orders[1][3]).toBe("Big cake");
  });
});
