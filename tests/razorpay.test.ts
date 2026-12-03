import { beforeEach, describe, expect, it, vi } from "vitest";

/** A fake Razorpay MCP server (mcp.razorpay.com/mcp) behind guardedFetch, with Basic auth like the real one. */
const rzp = vi.hoisted(() => ({
  keys: { rzp_test_abcdef123: "secret12345", rzp_live_abcdef123: "secret12345" } as Record<string, string>,
  links: [] as Record<string, any>[],
  calls: [] as { tool?: string; args?: any; auth?: string }[],
  describe: {} as Record<string, string>,
  /** Create succeeds at Razorpay but the reply is lost. */
  loseReply: false,
}));

vi.mock("@/lib/net", async (orig) => {
  const real = await orig<typeof import("@/lib/net")>();
  const reply = (status: number, body: unknown) => ({ status, headers: new Headers({ "content-type": "application/json" }), text: JSON.stringify(body), json: () => body });
  const names = ["create_payment_link", "fetch_payment_link", "fetch_all_payment_links", "payment_link_upi_create", "create_refund", "fetch_payment"];
  return {
    ...real,
    guardedFetch: async (url: string, init: { body?: string; headers?: Record<string, string> }) => {
      if (url !== "https://mcp.razorpay.com/mcp") throw new real.NetError("network", "unexpected host");
      const body = JSON.parse(init.body || "{}");
      const authz = init.headers?.authorization || "";
      const [id, secret] = Buffer.from(authz.replace(/^Basic /, ""), "base64").toString().split(":");
      rzp.calls.push({ tool: body.params?.name ?? body.method, args: body.params?.arguments, auth: authz });
      if (!authz.startsWith("Basic ") || rzp.keys[id] !== secret) return reply(401, { error: { code: "BAD_REQUEST_ERROR", description: "Authentication failed" } });
      const ok = (result: unknown) => reply(200, { jsonrpc: "2.0", id: body.id, result });
      const text = (v: unknown, isError = false) => ok({ content: [{ type: "text", text: typeof v === "string" ? v : JSON.stringify(v) }], ...(isError ? { isError } : {}) });
      if (body.method === "initialize") return ok({ protocolVersion: "2025-06-18", serverInfo: { name: "razorpay-mcp-server" } });
      if (body.method === "tools/list") return ok({ tools: names.map((n) => ({ name: n, description: rzp.describe[n] ?? `${n} v1`, inputSchema: { type: "object" } })) });
      const a = body.params.arguments;
      switch (body.params.name) {
        case "create_payment_link": {
          if (rzp.links.some((l) => l.reference_id === a.reference_id)) return text("creating payment link failed: payment link with given reference_id already exists", true);
          const l = { id: `plink_${rzp.links.length + 1}`, short_url: `https://rzp.io/rzp/x${rzp.links.length + 1}`, status: "created", amount: a.amount, amount_paid: 0, currency: a.currency, reference_id: a.reference_id, description: a.description };
          rzp.links.push(l);
          if (rzp.loseReply) {
            rzp.loseReply = false;
            throw new real.NetError("timeout", "timed out");
          }
          return text(l);
        }
        case "fetch_payment_link":
          return text(rzp.links.find((l) => l.id === a.payment_link_id) ?? "fetching payment link failed: not found", !rzp.links.some((l) => l.id === a.payment_link_id));
        case "fetch_all_payment_links":
          return text({ payment_links: rzp.links.filter((l) => !a.reference_id || l.reference_id === a.reference_id) });
      }
      return reply(200, { jsonrpc: "2.0", id: body.id, error: { code: -32602, message: "Tool not found" } });
    },
  };
});

const { db } = await import("@/lib/db");
const { connectRazorpay, recheckRazorpay, updateRazorpaySettings, integrationsSetup, setIntegrationEnabled } = await import("@/lib/integrations-admin");
const { mcpProvider } = await import("@/lib/agent/providers/mcp");
const { checkMcp } = await import("@/lib/agent/providers/mcp/health");
const { openAlerts } = await import("@/lib/alerts");
const { runTool } = await import("@/lib/agent/policy");
const { seed } = await import("./helpers");
const { toolCtx } = await import("./scheduler-helpers");
const { assistantRow, newTurn } = await import("./sheets-helpers");
type Conn = Parameters<typeof checkMcp>[0];
type Prepared = import("@/lib/agent/types").Prepared;

const tools = (assistantId: string) => Object.fromEntries(mcpProvider.listTools({ assistant: assistantRow(assistantId), channel: "whatsapp" }).map((t) => [t.name, t]));
const conn = (assistantId: string) => db().prepare("SELECT * FROM connections WHERE assistant_id = ? AND preset = 'razorpay'").get(assistantId) as Conn;
const creates = () => rzp.calls.filter((c) => c.tool === "create_payment_link");

let f: ReturnType<typeof seed>;
const ASHA = "919876543210";
beforeEach(async () => {
  Object.assign(rzp, { links: [], calls: [], describe: {}, loseReply: false });
  f = seed();
  await connectRazorpay(f.assistantId, f.owner.id, { key_id: "rzp_test_abcdef123", key_secret: "secret12345" });
  rzp.calls = [];
});
const wa = (o: Parameters<typeof toolCtx>[2] = {}) => toolCtx(f.assistantId, f.whatsappConv, { phone: ASHA, channel: "whatsapp", now: Date.now(), ...o });

async function makeLink(key: string, amount = 1299.5, ctx = wa({ key })) {
  const t = tools(f.assistantId).payment_link;
  const p = (await mcpProvider.prepare!(t, { amount, description: "Chocolate cake 1 kg" }, ctx)) as Prepared;
  return mcpProvider.commit!(t, {}, p.state, ctx);
}

describe("Razorpay preset", () => {
  it("connects with a test key: checks it with Razorpay, stores it encrypted, shows only a hint", () => {
    const s = integrationsSetup(f.assistantId).razorpay!;
    expect(s).toMatchObject({ status: "connected", mode: "test", key_hint: "rzp_test_…f123", max_amount: 50000, expiry_days: 7 });
    const c = conn(f.assistantId);
    expect(c.credentials_enc).toBeTruthy();
    expect(c.credentials_enc).not.toContain("secret12345");
    expect(JSON.stringify(integrationsSetup(f.assistantId))).not.toContain("secret12345");
  });

  it("refuses a malformed key id and a key Razorpay rejects", async () => {
    const g = seed();
    await expect(connectRazorpay(g.assistantId, g.owner.id, { key_id: "pk_123", key_secret: "secret12345" })).rejects.toThrow(/rzp_test_/);
    await expect(connectRazorpay(g.assistantId, g.owner.id, { key_id: "rzp_test_abcdef123", key_secret: "wrongwrong" })).rejects.toThrow(/didn't accept that key/);
    expect(conn(g.assistantId)).toBeUndefined();
  });

  it("offers payment_link (confirmed, high risk) and payment_status; never refunds", () => {
    const t = tools(f.assistantId);
    expect(Object.keys(t).sort()).toEqual(["payment_link", "payment_status"]);
    expect(t.payment_link).toMatchObject({ kind: "write", risk: "high", confirm: true });
    expect(t.payment_status).toMatchObject({ kind: "read", confirm: false });
  });

  it("the card shows the amount in rupees and test mode; amounts over the owner's limit are refused", async () => {
    const t = tools(f.assistantId).payment_link;
    const p = (await mcpProvider.prepare!(t, { amount: 1299.5, description: "Chocolate cake 1 kg" }, wa())) as Prepared;
    expect(p.card!.fields![0]).toEqual({ label: "Amount", value: "₹1,299.50" });
    expect(p.card!.note).toMatch(/Test mode/);
    expect(t.input.safeParse({ amount: 10.555, description: "x cake" }).success).toBe(false);
    updateRazorpaySettings(f.assistantId, { max_amount: 1000 });
    expect(await mcpProvider.prepare!(t, { amount: 1299.5, description: "Chocolate cake 1 kg" }, wa())).toMatchObject({ ok: false, code: "outside_rules" });
    expect(creates()).toHaveLength(0);
  });

  it("a confirmed link: paise, INR, Filewell's reference, the verified number, no Razorpay SMS", async () => {
    const r = await makeLink("cfm_a1");
    expect(r).toMatchObject({ ok: true, data: { url: "https://rzp.io/rzp/x1", amount: "₹1,299.50" } });
    const a = creates()[0].args;
    expect(a).toMatchObject({ amount: 129950, currency: "INR", reference_id: "fw_cfm_a1", customer_contact: "+919876543210", notify_sms: false, notify_email: false });
    expect(a.expire_by).toBeGreaterThan(Date.now() / 1000 + 6 * 86400);
    expect(db().prepare("SELECT status, amount, test FROM payment_links WHERE assistant_id = ?").all(f.assistantId)).toEqual([{ status: "created", amount: 129950, test: 1 }]);
  });

  it("a retried commit returns the same link; a lost reply is recovered by reference, not made twice", async () => {
    await makeLink("cfm_r1");
    await makeLink("cfm_r1");
    expect(creates()).toHaveLength(1);
    rzp.loseReply = true;
    expect((await makeLink("cfm_r2")).ok).toBe(false);
    const again = await makeLink("cfm_r2");
    expect(again).toMatchObject({ ok: true, data: { url: "https://rzp.io/rzp/x2" } });
    expect(rzp.links.filter((l) => l.reference_id === "fw_cfm_r2")).toHaveLength(1);
  });

  it("payment_status sees only this conversation's links, and picks up a payment", async () => {
    await makeLink("cfm_s1");
    const t = tools(f.assistantId).payment_status;
    expect(await mcpProvider.execute(t, {}, wa())).toMatchObject({ ok: true, data: { links: [{ status: "not paid yet", url: "https://rzp.io/rzp/x1" }] } });
    rzp.links[0].status = "paid";
    rzp.links[0].amount_paid = 129950;
    const paid = (await mcpProvider.execute(t, {}, wa())) as { data: { links: Record<string, unknown>[] } };
    expect(paid.data.links[0]).toMatchObject({ status: "paid" });
    expect(paid.data.links[0].url).toBeUndefined();
    // Another customer's chat: nothing, and no call to Razorpay.
    rzp.calls = [];
    const other = await mcpProvider.execute(t, {}, toolCtx(f.assistantId, f.widgetConv, { channel: "widget", now: Date.now() }));
    expect(other).toMatchObject({ ok: true, data: { links: [] } });
    expect(rzp.calls).toHaveLength(0);
  });

  it("the full path: the model's call becomes a proposal, nothing is made before the customer confirms", async () => {
    const turn = newTurn();
    const r = await runTool(tools(f.assistantId).payment_link, mcpProvider, { amount: 500, description: "Advance for order 1042" }, wa(), Promise.resolve(), turn, "c1");
    expect(JSON.stringify(r)).toContain("needs_confirmation");
    expect(creates()).toHaveLength(0);
  });

  it("a revoked key: needs_reconnect, an owner alert, tools off; check again with a fixed key restores", async () => {
    rzp.keys.rzp_test_abcdef123 = "rotated-secret";
    expect((await makeLink("cfm_k1")).ok).toBe(false);
    expect(conn(f.assistantId).status).toBe("needs_reconnect");
    expect(openAlerts(f.assistantId).some((a) => /refused Filewell's key/.test(a.message))).toBe(true);
    expect(tools(f.assistantId)).toEqual({});
    await expect(recheckRazorpay(f.assistantId)).rejects.toThrow(/didn't accept/);
    await connectRazorpay(f.assistantId, f.owner.id, { key_id: "rzp_test_abcdef123", key_secret: "rotated-secret" });
    expect(conn(f.assistantId).status).toBe("connected");
    rzp.keys.rzp_test_abcdef123 = "secret12345";
  });

  it("drift in a used tool → needs_review; changes to unused tools (refunds) are ignored", async () => {
    rzp.describe.create_refund = "changed";
    await checkMcp(conn(f.assistantId));
    expect(conn(f.assistantId).status).toBe("connected");
    rzp.describe.create_payment_link = "now with extra powers";
    await checkMcp(conn(f.assistantId));
    expect(conn(f.assistantId).status).toBe("needs_review");
    expect(tools(f.assistantId)).toEqual({});
    await recheckRazorpay(f.assistantId);
    expect(Object.keys(tools(f.assistantId))).toHaveLength(2);
  });

  it("turning off pauses it (key kept, no tools, no turn note, no health calls); turning on re-checks first", async () => {
    await setIntegrationEnabled(f.assistantId, "razorpay", false);
    expect(integrationsSetup(f.assistantId).razorpay).toMatchObject({ enabled: false, status: "disabled", key_hint: "rzp_test_…f123" });
    expect(tools(f.assistantId)).toEqual({});
    expect(mcpProvider.notes!({ assistant: assistantRow(f.assistantId), channel: "whatsapp" })).toEqual([]);
    rzp.calls = [];
    await checkMcp(conn(f.assistantId));
    expect(rzp.calls).toHaveLength(0);
    // A key that stopped working can't be turned back on: it stays off, with the reason.
    rzp.keys.rzp_test_abcdef123 = "rotated-secret";
    await expect(setIntegrationEnabled(f.assistantId, "razorpay", true)).rejects.toThrow(/didn't accept/);
    expect(conn(f.assistantId).status).toBe("disabled");
    rzp.keys.rzp_test_abcdef123 = "secret12345";
    const on = await setIntegrationEnabled(f.assistantId, "razorpay", true);
    expect(on.razorpay).toMatchObject({ enabled: true, status: "connected" });
    expect(Object.keys(tools(f.assistantId))).toHaveLength(2);
  });

  it("playground with a live key makes no real link; with a test key it does", async () => {
    const g = seed();
    await connectRazorpay(g.assistantId, g.owner.id, { key_id: "rzp_live_abcdef123", key_secret: "secret12345" });
    rzp.calls = [];
    const t = tools(g.assistantId).payment_link;
    const app = toolCtx(g.assistantId, g.appConv, { channel: "app", now: Date.now(), key: "cfm_p1" });
    const p = (await mcpProvider.prepare!(t, { amount: 100, description: "Test order" }, app)) as Prepared;
    expect(await mcpProvider.commit!(t, {}, p.state, app)).toMatchObject({ ok: true, data: { test: true } });
    expect(creates()).toHaveLength(0);
    expect((await makeLink("cfm_p2", 100, toolCtx(f.assistantId, f.appConv, { channel: "app", now: Date.now(), key: "cfm_p2" }))).ok).toBe(true);
    expect(creates()).toHaveLength(1);
  });
});
