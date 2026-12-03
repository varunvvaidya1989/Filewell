import { beforeEach, describe, expect, it, vi } from "vitest";

/** A fake Shopify store behind guardedFetch: /api/ucp/mcp (catalog) and /api/mcp (policies). */
const store = vi.hoisted(() => ({
  calls: [] as { url: string; body: { method: string; params: Record<string, unknown> } }[],
  /** Changes a tool's description (drift). */
  describe: {} as Record<string, string>,
  /** Leaves tools out of tools/list. */
  hide: [] as string[],
  /** Fails every call with this HTTP status. */
  down: 0,
  sse: false,
}));

vi.mock("@/lib/net", async (orig) => {
  const real = await orig<typeof import("@/lib/net")>();
  const reply = (status: number, body: unknown, sse: boolean) => {
    const text = sse ? `event: message\ndata: ${JSON.stringify(body)}\n\n` : JSON.stringify(body);
    const headers = new Headers({ "content-type": sse ? "text/event-stream" : "application/json" });
    return { status, headers, text, json: () => JSON.parse(text) };
  };
  const product = (n: number) => ({
    id: `gid://shopify/Product/${n}`,
    title: `Wool Runner ${n}`,
    description: { html: "<p>Soft &amp; <b>warm</b>.</p><script>alert(1)</script>" },
    url: `https://shop.example.com/products/runner-${n}`,
    price_range: { min: { amount: 129900, currency: "INR" }, max: { amount: 129900, currency: "INR" } },
    options: [{ name: "Size", values: [{ label: "8" }, { label: "9" }] }],
    variants: [
      { id: `gid://shopify/ProductVariant/${n}01`, title: "8", price: { amount: 129900, currency: "INR" }, availability: { available: false }, options: [{ name: "Size", label: "8" }] },
      { id: `gid://shopify/ProductVariant/${n}02`, title: "9", price: { amount: 139950, currency: "INR" }, availability: { available: true }, options: [{ name: "Size", label: "9" }] },
    ],
  });
  const tool = (name: string) => ({ name, description: store.describe[name] ?? `${name} v1`, inputSchema: { type: "object" } });
  return {
    ...real,
    guardedFetch: async (url: string, init: { body?: string }) => {
      const u = new URL(url);
      const body = JSON.parse(init.body || "{}");
      store.calls.push({ url, body });
      if (u.hostname !== "shop.example.com") throw new real.NetError("network", "getaddrinfo ENOTFOUND");
      if (store.down) return reply(store.down, { error: "down" }, false);
      const ok = (result: unknown) => reply(200, { jsonrpc: "2.0", id: body.id, result }, store.sse);
      const ucp = u.pathname === "/api/ucp/mcp";
      if (body.method === "initialize") return ok({ protocolVersion: "2025-06-18", serverInfo: { name: ucp ? "universal-commerce" : "storefront" } });
      if (body.method === "tools/list")
        return ok({ tools: (ucp ? ["search_catalog", "get_product", "complete_checkout"] : ["search_shop_policies_and_faqs"]).filter((t) => !store.hide.includes(t)).map(tool) });
      const { name, arguments: args } = body.params as { name: string; arguments: Record<string, any> };
      if (ucp && !args.meta?.["ucp-agent"]?.profile)
        return reply(422, { jsonrpc: "2.0", id: body.id, error: { code: -32001, message: "UCP discovery failed", data: { code: "invalid_profile_url" } } }, false);
      const text = (v: unknown) => ok({ content: [{ type: "text", text: JSON.stringify(v) }] });
      if (name === "search_catalog") return text({ products: [1, 2, 3, 4, 5, 6].map(product), pagination: { has_next_page: true } });
      if (name === "get_product") {
        const p = product(Number(String(args.catalog.id).split("/").pop()));
        const pick = args.catalog.selected?.[0]?.label;
        return text({ product: { ...p, variants: p.variants.filter((v) => !pick || v.title === pick).slice(0, 1) } });
      }
      if (name === "search_shop_policies_and_faqs") return text([{ question: "Returns?", answer: "Returns within 15 days." }]);
      return reply(200, { jsonrpc: "2.0", id: body.id, error: { code: -32602, message: "Tool not found" } }, false);
    },
  };
});

const { db } = await import("@/lib/db");
const { connectShopify, recheckShopify, integrationsSetup, setIntegrationEnabled } = await import("@/lib/integrations-admin");
const { mcpProvider } = await import("@/lib/agent/providers/mcp");
const { checkMcp } = await import("@/lib/agent/providers/mcp/health");
const { normalizeShop, money } = await import("@/lib/agent/providers/mcp/shopify");
const { getConnection, disconnect } = await import("@/lib/connections");
const { openAlerts } = await import("@/lib/alerts");
const { runTool } = await import("@/lib/agent/policy");
const { seed } = await import("./helpers");
const { toolCtx } = await import("./scheduler-helpers");
const { assistantRow, newTurn } = await import("./sheets-helpers");
type Conn = Parameters<typeof checkMcp>[0];

const tools = (assistantId: string) => Object.fromEntries(mcpProvider.listTools({ assistant: assistantRow(assistantId), channel: "widget" }).map((t) => [t.name, t]));
const conn = (assistantId: string) => db().prepare("SELECT * FROM connections WHERE assistant_id = ? AND provider = 'mcp'").get(assistantId) as Conn;

let f: ReturnType<typeof seed>;
beforeEach(async () => {
  Object.assign(store, { calls: [], describe: {}, hide: [], down: 0, sse: false });
  f = seed();
  await connectShopify(f.assistantId, f.owner.id, { shop: "https://Shop.Example.com/collections/all", country: "IN" });
  store.calls = [];
});
const ctx = () => toolCtx(f.assistantId, f.widgetConv, { channel: "widget", now: Date.now() });

describe("Shopify storefront preset", () => {
  it("normalises store addresses and formats minor-unit prices", () => {
    expect(normalizeShop("HTTPS://www.Store.com/products/x?y=1")).toBe("www.store.com");
    for (const bad of ["localhost", "user@evil.com", "shop.com:8443", "http://", "a"]) expect(normalizeShop(bad)).toBeNull();
    expect(money({ amount: 129900, currency: "INR" })).toBe("₹1,299");
    expect(money({ amount: 139950, currency: "INR" })).toBe("₹1,399.50");
    expect(money({ amount: 1500, currency: "JPY" })).toBe("JP¥1,500");
  });

  it("connects: stores the normalised shop and currency, offers four read tools, never checkout", () => {
    const s = integrationsSetup(f.assistantId).shopify!;
    expect(s).toMatchObject({ shop: "shop.example.com", country: "IN", currency: "INR", status: "connected" });
    const t = tools(f.assistantId);
    expect(Object.keys(t).sort()).toEqual(["checkout_link", "get_product", "search_products", "store_policies"]);
    expect(Object.values(t).every((x) => x.kind === "read" && !x.confirm)).toBe(true);
  });

  it("refuses an address that isn't a reachable Shopify store", async () => {
    const g = seed();
    await expect(connectShopify(g.assistantId, g.owner.id, { shop: "other.example.org", country: "IN" })).rejects.toThrow(/Couldn't reach/);
    await expect(connectShopify(g.assistantId, g.owner.id, { shop: "127.0.0.1", country: "IN" })).rejects.toThrow(/web address/);
    expect(conn(g.assistantId)).toBeUndefined();
  });

  it("search sends the agent profile and country, converts the price filter, and trims results", async () => {
    const r = await mcpProvider.execute(tools(f.assistantId).search_products, { query: "runner", max_price: 1500 }, ctx());
    const args = (store.calls[0].body.params as { arguments: any }).arguments;
    expect(args.meta["ucp-agent"].profile).toMatch(/^https:\/\//);
    expect(args.catalog).toMatchObject({ query: "runner", context: { address_country: "IN" }, filters: { available: true, price: { max: 150000 } }, pagination: { limit: 5 } });
    expect(r.ok).toBe(true);
    const data = (r as { data: any }).data;
    expect(data.products).toHaveLength(5);
    expect(data.more_available).toBe(true);
    expect(data.products[0]).toMatchObject({ product_id: "1", price: "₹1,299", variants: [{ variant_id: "101", available: false }, { variant_id: "102", price: "₹1,399.50", available: true }] });
    expect((r as { text: string }).text).toContain("in stock: 9");
  });

  it("get_product checks the chosen size and strips description HTML", async () => {
    const r = await mcpProvider.execute(tools(f.assistantId).get_product, { product_id: "gid://shopify/Product/7", options: { Size: "9" } }, ctx());
    const data = (r as { data: any }).data;
    expect(data.description).toBe("Soft & warm .");
    expect(data.selected_variant).toMatchObject({ variant_id: "702", available: true, matches_requested_options: true });
  });

  it("reads policies from the storefront MCP (SSE replies too)", async () => {
    store.sse = true;
    const r = await mcpProvider.execute(tools(f.assistantId).store_policies, { question: "returns?" }, ctx());
    expect(store.calls[0].url).toBe("https://shop.example.com/api/mcp");
    expect((r as { data: any }).data.answers[0]).toEqual({ question: "Returns?", answer: "Returns within 15 days." });
  });

  it("checkout_link builds a cart permalink in code, merging quantities, and rejects bad ids", async () => {
    const t = tools(f.assistantId).checkout_link;
    const r = await mcpProvider.execute(t, { items: [{ variant_id: "gid://shopify/ProductVariant/102", quantity: 2 }, { variant_id: "102", quantity: 1 }, { variant_id: "201", quantity: 1 }] }, ctx());
    expect((r as { data: any }).data.url).toBe("https://shop.example.com/cart/102:3,201:1");
    expect(store.calls).toHaveLength(0);
    expect(t.input.safeParse({ items: [{ variant_id: "1/../../evil", quantity: 1 }] }).success).toBe(false);
    expect(t.input.safeParse({ items: [{ variant_id: "1", quantity: 11 }] }).success).toBe(false);
  });

  it("runs through the policy layer like any read tool", async () => {
    const turn = newTurn();
    const r = await runTool(tools(f.assistantId).search_products, mcpProvider, { query: "runner" }, ctx(), Promise.resolve(), turn, "call_1");
    expect(JSON.stringify(r)).toContain("Wool Runner 1");
    expect(turn.evidence.join("\n")).toContain("Wool Runner 1");
  });

  it("a server outage counts against the connection and the tool says so", async () => {
    store.down = 503;
    const t = tools(f.assistantId).search_products;
    for (let i = 0; i < 3; i++) expect((await mcpProvider.execute(t, { query: "x" }, ctx())).ok).toBe(false);
    expect(getConnection(f.assistantId, conn(f.assistantId).id)!.status).toBe("unreachable");
    expect(tools(f.assistantId)).toEqual({});
    expect(mcpProvider.notes!({ assistant: assistantRow(f.assistantId), channel: "widget" } as never)[0]).toContain("https://shop.example.com");
  });

  it("health check: a changed tool takes the store to needs_review with an alert; check again restores it", async () => {
    await checkMcp(conn(f.assistantId));
    expect(conn(f.assistantId).status).toBe("connected");
    store.describe.search_catalog = "search_catalog v2: now also does X";
    await checkMcp(conn(f.assistantId));
    expect(conn(f.assistantId).status).toBe("needs_review");
    expect(tools(f.assistantId)).toEqual({});
    expect(openAlerts(f.assistantId).some((a) => a.kind === "tools_changed")).toBe(true);
    expect(integrationsSetup(f.assistantId).shopify!.changed).toEqual(["search_catalog"]);
    // Unrelated tools (checkout) changing doesn't matter.
    await recheckShopify(f.assistantId);
    expect(conn(f.assistantId).status).toBe("connected");
    expect(openAlerts(f.assistantId).some((a) => a.kind === "tools_changed")).toBe(false);
    expect(Object.keys(tools(f.assistantId))).toHaveLength(4);
  });

  it("a store without the policies tool still works, without store_policies; losing a required tool is drift", async () => {
    store.hide = ["search_shop_policies_and_faqs"];
    await recheckShopify(f.assistantId);
    expect(Object.keys(tools(f.assistantId)).sort()).toEqual(["checkout_link", "get_product", "search_products"]);
    await checkMcp(conn(f.assistantId));
    expect(conn(f.assistantId).status).toBe("connected");
    store.hide = ["get_product"];
    await checkMcp(conn(f.assistantId));
    expect(conn(f.assistantId).status).toBe("needs_review");
  });

  it("ignores changes to tools Filewell doesn't call", async () => {
    store.describe.complete_checkout = "changed";
    await checkMcp(conn(f.assistantId));
    expect(conn(f.assistantId).status).toBe("connected");
  });

  it("disconnecting removes the tools and the approved snapshots", async () => {
    const id = conn(f.assistantId).id;
    expect(await disconnect(f.assistantId, id)).toBe(true);
    expect(tools(f.assistantId)).toEqual({});
    expect(db().prepare("SELECT COUNT(*) AS n FROM tool_snapshots WHERE connection_id = ?").get(id)).toEqual({ n: 0 });
    expect(integrationsSetup(f.assistantId).shopify).toBeNull();
  });

  it("can be paused and resumed; resuming runs a live check", async () => {
    await setIntegrationEnabled(f.assistantId, "shopify_storefront", false);
    expect(tools(f.assistantId)).toEqual({});
    expect(integrationsSetup(f.assistantId).shopify).toMatchObject({ enabled: false, shop: "shop.example.com" });
    store.calls = [];
    await setIntegrationEnabled(f.assistantId, "shopify_storefront", true);
    expect(store.calls.some((c) => (c.body.params as { name?: string }).name === "search_catalog")).toBe(true);
    expect(Object.keys(tools(f.assistantId))).toHaveLength(4);
  });

  it("tools belong to their own assistant", async () => {
    const g = seed();
    expect(tools(g.assistantId)).toEqual({});
    const other = toolCtx(g.assistantId, g.widgetConv, { channel: "widget", now: Date.now() });
    const r = await mcpProvider.execute(tools(f.assistantId).search_products, { query: "x" }, other);
    expect(r).toMatchObject({ ok: false, code: "unavailable" });
    expect(store.calls).toHaveLength(0);
  });
});
