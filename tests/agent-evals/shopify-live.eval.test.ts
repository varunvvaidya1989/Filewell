/**
 * Live check of the Shopify Storefront preset against a real public store (no model, no account).
 * Run only on request, with a store's address:
 *   SHOPIFY_LIVE_STORE=www.allbirds.com NODE_OPTIONS=--use-system-ca npx vitest run tests/agent-evals/shopify-live.eval.test.ts
 * Locally (APP_URL not public) calls use Shopify's public test agent profile.
 */
import { describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { connectShopify } from "@/lib/integrations-admin";
import { mcpProvider } from "@/lib/agent/providers/mcp";
import { checkMcp } from "@/lib/agent/providers/mcp/health";
import { getConnection } from "@/lib/connections";
import { seed } from "../helpers";
import { toolCtx } from "../scheduler-helpers";
import { assistantRow } from "../sheets-helpers";

const store = process.env.SHOPIFY_LIVE_STORE;
const T = 60_000;

describe.skipIf(!store)("Shopify storefront, live", () => {
  it("connects, searches, looks up a size, answers a policy question and makes a checkout link", { timeout: T }, async () => {
    const f = seed();
    const setup = await connectShopify(f.assistantId, f.owner.id, { shop: store!, country: "IN" });
    expect(setup.shopify?.status).toBe("connected");
    const tools = Object.fromEntries(mcpProvider.listTools({ assistant: assistantRow(f.assistantId), channel: "widget" }).map((t) => [t.name, t]));
    console.log("tools:", Object.keys(tools), "currency:", setup.shopify?.currency);
    const ctx = toolCtx(f.assistantId, f.widgetConv, { channel: "widget", now: Date.now() });

    const search = await mcpProvider.execute(tools.search_products, { query: "shoes" }, ctx);
    expect(search.ok).toBe(true);
    const data = (search as { data: { products: { product_id: string; title: string; price: string; options?: string; variants: { variant_id: string; title: string }[] }[] } }).data;
    console.log("search:", JSON.stringify(data).length, "chars;", JSON.stringify(data.products[0]).slice(0, 600));
    console.log("text:", (search as { text: string }).text.slice(0, 400));
    expect(JSON.stringify(data).length).toBeLessThan(6_000);
    const p = data.products[0];

    const opt = p.options?.split(";")[0]?.split(":");
    const options = opt && opt[1] ? { [opt[0].trim()]: opt[1].split(",")[1]?.trim() || opt[1].split(",")[0].trim() } : undefined;
    const detail = await mcpProvider.execute(tools.get_product, { product_id: p.product_id, ...(options ? { options } : {}) }, ctx);
    console.log("get_product", JSON.stringify(options), JSON.stringify(detail).slice(0, 700));
    expect(detail.ok).toBe(true);

    if (tools.store_policies) {
      const pol = await mcpProvider.execute(tools.store_policies, { question: "What is your return policy?", policy_types: ["refund"] }, ctx);
      console.log("policies:", JSON.stringify(pol).slice(0, 500));
      expect(pol.ok).toBe(true);
    }

    const link = await mcpProvider.execute(tools.checkout_link, { items: [{ variant_id: p.variants[0].variant_id, quantity: 1 }] }, ctx);
    console.log("checkout:", JSON.stringify(link));
    expect(link.ok).toBe(true);

    const c = db().prepare("SELECT * FROM connections WHERE assistant_id = ?").get(f.assistantId) as Parameters<typeof checkMcp>[0];
    await checkMcp(c);
    expect(getConnection(f.assistantId, c.id)!.status).toBe("connected");
  });
});
