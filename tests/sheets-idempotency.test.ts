/**
 * Sheets idempotency (Phase 3): the Sheets append API isn't idempotent, so Filewell writes the
 * confirmation id into the reference column and looks for it before adding again. Also: the full
 * propose → confirm → commit path, a double tap, and playground dry runs.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db, type Assistant, type Conversation, type SheetMapping } from "@/lib/db";
import { runTool } from "@/lib/agent/policy";
import { resolvePending } from "@/lib/agent/confirm";
import { findTool } from "@/lib/agent/registry";
import { sheetsProvider } from "@/lib/agent/providers/sheets";
import type { Prepared } from "@/lib/agent/types";
import { seed } from "./helpers";
import { toolCtx } from "./scheduler-helpers";
import { ASHA, connectSheets, fake, installFakeSheets, mapOrders, newTurn, sheetTools } from "./sheets-helpers";

let f: ReturnType<typeof seed>;
let m: SheetMapping;

beforeEach(async () => {
  installFakeSheets();
  f = seed();
  db().prepare("UPDATE assistants SET mode = 'agentic' WHERE id = ?").run(f.assistantId);
  db().prepare("UPDATE conversations SET verified_phone = ?, verified_via = 'whatsapp' WHERE id = ?").run(ASHA, f.whatsappConv);
  m = await mapOrders(f, connectSheets(f).id);
});
afterEach(() => vi.unstubAllGlobals());

const wa = (o: Parameters<typeof toolCtx>[2] = {}) => toolCtx(f.assistantId, f.whatsappConv, { phone: ASHA, now: Date.now(), ...o });
const appends = () => fake.calls.filter((c) => c.url.includes(":append"));
const rowsWithRef = (ref: string) => fake.tabs.Orders.filter((r) => r[7] === ref);

describe("adding a row", () => {
  it("writes the confirmation id into the reference column, the verified phone, and nothing hidden; as RAW text", async () => {
    const t = sheetTools(f.assistantId).add_order;
    const p = (await sheetsProvider.prepare!(t, { item: "=IMPORTXML(\"http://x\")", delivery_address: "7 Lane" }, wa())) as Prepared;
    expect(p.card).toMatchObject({ title: "Add order", fields: [{ label: "Item" }, { label: "Delivery address", value: "7 Lane" }, { label: "Phone", value: "+91 98765 •••10" }] });
    const r = await sheetsProvider.commit!(t, {}, p.state, wa({ key: "cfm_abc" }));
    expect(r).toMatchObject({ ok: true, data: { status: "added" } });
    const row = rowsWithRef("cfm_abc");
    expect(row).toHaveLength(1);
    expect(row[0]).toEqual(["", "", "+919876543210", "=IMPORTXML(\"http://x\")", "", "7 Lane", "", "cfm_abc"]);
    // A customer's '=…' is stored as text, never run as a formula.
    expect(appends()[0].url).toContain("valueInputOption=RAW");
  });

  it("a retried commit finds its reference and doesn't add the row twice", async () => {
    const t = sheetTools(f.assistantId).add_order;
    const p = (await sheetsProvider.prepare!(t, { item: "Pie" }, wa())) as Prepared;
    await sheetsProvider.commit!(t, {}, p.state, wa({ key: "cfm_retry" }));
    const again = await sheetsProvider.commit!(t, {}, p.state, wa({ key: "cfm_retry" }));
    expect(again).toMatchObject({ ok: true, data: { status: "added" } });
    expect(appends()).toHaveLength(1);
    expect(rowsWithRef("cfm_retry")).toHaveLength(1);
  });

  it("a row with the same id is a conflict, found before the customer is asked", async () => {
    await mapOrders(f, connectSheets(f).id, {
      sheet_title: "Orders",
      record_noun: "booking",
      columns: [
        { header: "Order ID", access: "rw", type: "text", required: true },
        { header: "Item", access: "rw", type: "text" },
      ],
      allow_update: false,
    });
    const r = await sheetsProvider.prepare!(sheetTools(f.assistantId).add_booking, { order_id: "#1042", item: "x" }, wa());
    expect(r).toMatchObject({ ok: false, code: "conflict" });
  });

  it("on the website, a new customer's typed phone is used; the verified number wins when there is one", async () => {
    const t = sheetTools(f.assistantId, "widget").add_order;
    const web = toolCtx(f.assistantId, f.widgetConv, { phone: null, channel: "widget", now: Date.now() });
    expect(await sheetsProvider.prepare!(t, { item: "Pie" }, web)).toMatchObject({ ok: false, code: "invalid_input" });
    const typed = (await sheetsProvider.prepare!(t, { item: "Pie", phone: "98123 45678" }, web)) as Prepared;
    expect((typed.state as { phone: string }).phone).toBe("919812345678");
    const verified = (await sheetsProvider.prepare!(t, { item: "Pie", phone: "98123 45678" }, wa())) as Prepared;
    expect((verified.state as { phone: string }).phone).toBe(ASHA);
  });
});

describe("confirm then commit", () => {
  it("proposes with a card, commits once on 'yes', and a second tap gets the same answer", async () => {
    const assistant = db().prepare("SELECT * FROM assistants WHERE id = ?").get(f.assistantId) as Assistant;
    const conversation = () => db().prepare("SELECT * FROM conversations WHERE id = ?").get(f.whatsappConv) as Conversation;
    const tool = findTool(assistant, "whatsapp", `sheets.${m.id}.add_row`)!;
    const turn = newTurn();
    const proposed = await runTool(tool.meta, tool.provider, { item: "Cupcakes" }, wa(), Promise.resolve(), turn, "call_1");
    expect(proposed).toMatchObject({ status: "needs_confirmation" });
    expect(appends()).toHaveLength(0);

    const { signal: _s, ...base } = wa();
    const lookup = (k: string) => findTool(assistant, "whatsapp", k);
    const answer = (id: string) => resolvePending({ assistant, conversation: conversation(), ctx: base, lookup, button: { id, decision: "yes" }, text: "Confirm" });
    const first = await answer(turn.proposed!.id);
    const second = await answer(turn.proposed!.id);
    expect(first).toMatchObject({ kind: "committed" });
    expect(second).toMatchObject({ kind: "committed" });
    expect(appends()).toHaveLength(1);
    expect(rowsWithRef(turn.proposed!.id)).toHaveLength(1);
    // Audited: the proposal and one commit.
    const phases = (db().prepare("SELECT phase, status FROM tool_calls WHERE conversation_id = ? ORDER BY created_at, rowid").all(f.whatsappConv) as { phase: string }[]).map((r) => r.phase);
    expect(phases).toEqual(["propose", "commit"]);
  });
});

describe("playground", () => {
  it("commits are dry runs: nothing is written to the sheet", async () => {
    const t = sheetTools(f.assistantId, "app");
    const app = toolCtx(f.assistantId, f.appConv, { phone: ASHA, channel: "app", now: Date.now() });
    const add = (await sheetsProvider.prepare!(t.add_order, { item: "Test cake" }, app)) as Prepared;
    expect(await sheetsProvider.commit!(t.add_order, {}, add.state, { ...app, idempotencyKey: "cfm_t1" })).toMatchObject({ ok: true, data: { test: true } });
    const upd = (await sheetsProvider.prepare!(t.update_order, { key: "1042", item: "Test" }, app)) as Prepared;
    expect(await sheetsProvider.commit!(t.update_order, {}, upd.state, { ...app, idempotencyKey: "cfm_t2" })).toMatchObject({ ok: true, data: { test: true } });
    expect(fake.calls.filter((c) => c.method === "POST")).toHaveLength(0);
  });
});

describe("failures", () => {
  it("Google errors become 'unavailable' for the model; a file that's gone takes the sheet offline", async () => {
    const t = sheetTools(f.assistantId);
    fake.fail = () => new Response(JSON.stringify({ error: { message: "backend" } }), { status: 503 });
    expect(await sheetsProvider.execute(t.find_order, {}, wa())).toMatchObject({ ok: false, code: "unavailable" });
    expect(db().prepare("SELECT status FROM sheet_mappings WHERE id = ?").get(m.id)).toEqual({ status: "active" });
    fake.fail = () => new Response(JSON.stringify({ error: { message: "Requested entity was not found." } }), { status: 404 });
    expect(await sheetsProvider.execute(t.find_order, {}, wa())).toMatchObject({ ok: false, code: "unavailable" });
    expect(db().prepare("SELECT status FROM sheet_mappings WHERE id = ?").get(m.id)).toEqual({ status: "needs_review" });
  });
});
