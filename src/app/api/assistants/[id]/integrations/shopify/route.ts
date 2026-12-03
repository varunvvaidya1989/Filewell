import { route, json, authed } from "@/lib/api";
import { requireAssistantApi } from "@/lib/access";
import { connectShopify, enabledInput, integrationsSetup, PRESETS_IDS, recheckShopify, requireIntegrationsPlan, setIntegrationEnabled, shopifyInput } from "@/lib/integrations-admin";

export const runtime = "nodejs";

/** The assistant's Shopify store connection. Disconnect with DELETE /connections?connection=… */
export const GET = route<{ id: string }>(async (_req, { id }) => {
  const user = await authed();
  requireAssistantApi(user, id, "manage");
  return json(integrationsSetup(id));
});

/** Connects a store: checks it's a Shopify storefront and runs a test search first. */
export const POST = route<{ id: string }>(async (req, { id }) => {
  const user = await authed();
  const { assistant } = requireAssistantApi(user, id, "manage");
  requireIntegrationsPlan(assistant);
  const body = shopifyInput.parse(await req.json());
  return json(await connectShopify(id, user.id, body), 201);
});

/** "Check again": tests the store and approves its current tools (after Shopify changed them). */
export const PUT = route<{ id: string }>(async (_req, { id }) => {
  const user = await authed();
  const { assistant } = requireAssistantApi(user, id, "manage");
  requireIntegrationsPlan(assistant);
  return json(await recheckShopify(id));
});

/** Turns the store on or off (off keeps the connection; on runs a live check first). */
export const PATCH = route<{ id: string }>(async (req, { id }) => {
  const user = await authed();
  const { assistant } = requireAssistantApi(user, id, "manage");
  const { enabled } = enabledInput.parse(await req.json());
  if (enabled) requireIntegrationsPlan(assistant);
  return json(await setIntegrationEnabled(id, PRESETS_IDS.shopify, enabled));
});
