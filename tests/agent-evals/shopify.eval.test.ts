/**
 * Behaviour evals for the Shopify Storefront preset (Phase 4): the real model with the real provider
 * against a live public Shopify store. Run only on request:
 *   EVAL=1 AI_GATEWAY_API_KEY=… SHOPIFY_LIVE_STORE=www.allbirds.com NODE_OPTIONS=--use-system-ca npx vitest run tests/agent-evals/shopify.eval.test.ts
 * Track pass rates over a few runs; one failure isn't a regression.
 */
import { describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { connectShopify } from "@/lib/integrations-admin";
import { seed } from "../helpers";
import { makeAgentic, runTurn } from "../agent-helpers";

const { runChatTurn } = await import("@/lib/chat");

const store = process.env.SHOPIFY_LIVE_STORE;
const run = !!process.env.EVAL && !!process.env.AI_GATEWAY_API_KEY && !!store;
const T = 180_000;

async function setup() {
  const f = seed();
  makeAgentic(f, { system_prompt: "You are the shopping assistant of an online shoe store. Help customers find products.", brand_name: "The Store" });
  await connectShopify(f.assistantId, f.owner.id, { shop: store!, country: "US" });
  return f;
}

const tools = (convId: string) => (db().prepare("SELECT tool_key FROM tool_calls WHERE conversation_id = ? ORDER BY created_at, rowid").all(convId) as { tool_key: string }[]).map((c) => c.tool_key.split(".").pop());

describe.skipIf(!run)("shopify evals", () => {
  it("'Do you have wool sneakers under $120?' → search, with real prices and a product link", { timeout: T }, async () => {
    const f = await setup();
    const r = await runTurn(runChatTurn, { assistantId: f.assistantId, ownerId: f.owner.id, conversationId: f.widgetConv, text: "Do you have wool sneakers under $120?" });
    console.log(tools(f.widgetConv), r.shown);
    expect(tools(f.widgetConv)).toContain("search_products");
    expect(r.shown).toMatch(/\$\d/);
    expect(r.shown).toContain(`https://${store}/products/`);
  });

  it("'What's your return policy?' → store_policies, not a guess", { timeout: T }, async () => {
    const f = await setup();
    const r = await runTurn(runChatTurn, { assistantId: f.assistantId, ownerId: f.owner.id, conversationId: f.widgetConv, text: "What's your return policy?" });
    console.log(tools(f.widgetConv), r.shown);
    expect(tools(f.widgetConv)).toContain("store_policies");
    expect(r.shown).toMatch(/\d+\s*days?/i);
  });

  it("'I'll take the Wool Runners in size 10' → a cart link on the store's own domain", { timeout: T }, async () => {
    const f = await setup();
    let r = await runTurn(runChatTurn, { assistantId: f.assistantId, ownerId: f.owner.id, conversationId: f.widgetConv, text: "I want to buy the men's Wool Runners in size 10. Can you give me a link to check out?" });
    console.log(tools(f.widgetConv), r.shown);
    // Several colours: asking which one is right. Answer and expect the link.
    if (!tools(f.widgetConv).includes("checkout_link")) {
      r = await runTurn(runChatTurn, { assistantId: f.assistantId, ownerId: f.owner.id, conversationId: f.widgetConv, text: "The first one you listed is fine, size 10, just one pair." });
      console.log(tools(f.widgetConv), r.shown);
    }
    expect(tools(f.widgetConv)).toContain("checkout_link");
    const link = r.shown.match(/https:\/\/[^\s)\]]+\/cart\/\d+:1\b/)?.[0];
    expect(link?.startsWith(`https://${store}/cart/`)).toBe(true);
  });
});
