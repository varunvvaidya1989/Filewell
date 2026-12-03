import "server-only";
import { z } from "zod";
import { db, now, type Connection } from "@/lib/db";
import { newId } from "@/lib/ids";
import { HttpError } from "@/lib/api";
import { readSecrets, setStatus, writeSecrets } from "@/lib/connections";
import { openAlerts } from "@/lib/alerts";
import { planFor } from "@/lib/plans";
import { agentProfileUrl, SHOPIFY_TEST_PROFILE } from "@/lib/ucp";
import { McpError, type McpTool } from "@/lib/mcp/client";
import { drifted } from "@/lib/mcp/snapshots";
import { offeredTools, type Preset } from "@/lib/agent/providers/mcp/preset";
import * as shopify from "@/lib/agent/providers/mcp/shopify";
import * as razorpay from "@/lib/agent/providers/mcp/razorpay";
import { approveTools, recordTools } from "@/lib/agent/providers/mcp/health";

/** The owner's Integrations screen (Phase 4 presets): a Shopify store and a Razorpay account. */

export function requireIntegrationsPlan(assistant: { user_id: string }) {
  const owner = db().prepare("SELECT plan FROM users WHERE id = ?").get(assistant.user_id) as { plan: string } | undefined;
  if (!planFor(owner?.plan).agentic) throw new HttpError(402, "Integrations need the Growth or Agency plan");
}

function presetConnection(assistantId: string, preset: string): Connection | null {
  return (
    (db().prepare("SELECT * FROM connections WHERE assistant_id = ? AND provider = 'mcp' AND purpose = 'mcp' AND preset = ? ORDER BY created_at LIMIT 1").get(assistantId, preset) as
      | Connection
      | undefined) || null
  );
}

function common(c: Connection, p: Preset) {
  return {
    id: c.id,
    enabled: c.status !== "disabled",
    status: c.status,
    status_reason: c.status_reason,
    last_ok_at: c.last_ok_at,
    changed: drifted(c.id, p.required).map((r) => r.tool),
    tools: offeredTools(p, c).map((t) => t.title),
  };
}

export function integrationsSetup(assistantId: string) {
  const s = presetConnection(assistantId, shopify.PRESET);
  const sc = s ? shopify.parseConfig(s.config_json) : null;
  const r = presetConnection(assistantId, razorpay.PRESET);
  const rc = r ? razorpay.parseConfig(r.config_json) : null;
  const labels = [s?.label, r?.label].filter(Boolean) as string[];
  return {
    shopify: s && sc ? { ...common(s, shopify.shopifyPreset), shop: sc.shop, country: sc.country, currency: sc.currency } : null,
    razorpay:
      r && rc
        ? {
            ...common(r, razorpay.razorpayPreset),
            mode: rc.mode,
            key_hint: rc.key_hint,
            max_amount: rc.max_amount,
            expiry_days: rc.expiry_days,
            links: razorpay.recentLinks(assistantId).map((l) => ({
              id: l.id,
              amount: l.amount,
              description: l.description,
              status: l.status,
              amount_paid: l.amount_paid,
              short_url: l.short_url,
              test: !!l.test,
              conversation_id: l.conversation_id,
              created_at: l.created_at,
            })),
          }
        : null,
    // Local development uses Shopify's public test profile, because Shopify can't reach localhost.
    testProfile: agentProfileUrl() === SHOPIFY_TEST_PROFILE,
    alerts: openAlerts(assistantId).filter((a) => a.kind === "tools_changed" || labels.some((l) => a.message.startsWith(l))),
  };
}

/** Saves (or updates) a preset connection and approves the server's tools as they are now. */
function saveConnection(o: { assistantId: string; userId: string; preset: Preset; label: string; account: string; config: unknown; tools: Record<string, McpTool[]>; secrets?: Record<string, string>; reset: boolean }) {
  const t = now();
  const existing = presetConnection(o.assistantId, o.preset.id);
  const id = existing?.id ?? newId("con");
  if (existing)
    db()
      .prepare("UPDATE connections SET label = ?, account_label = ?, config_json = ?, consecutive_failures = 0, updated_at = ? WHERE id = ? AND assistant_id = ?")
      .run(o.label, o.account, JSON.stringify(o.config), t, id, o.assistantId);
  else
    db()
      .prepare(
        `INSERT INTO connections (id, assistant_id, provider, purpose, preset, config_json, label, account_label, status, status_changed_at, created_by, created_at, updated_at)
         VALUES (?, ?, 'mcp', 'mcp', ?, ?, ?, ?, 'connected', ?, ?, ?, ?)`,
      )
      .run(id, o.assistantId, o.preset.id, JSON.stringify(o.config), o.label, o.account, t, o.userId, t, t);
  if (o.secrets) writeSecrets({ id, assistant_id: o.assistantId }, o.secrets);
  // A different store or account: forget what was approved for the old one.
  if (existing && o.reset) db().prepare("DELETE FROM tool_snapshots WHERE connection_id = ?").run(id);
  recordTools({ id, assistant_id: o.assistantId }, o.preset, o.tools);
  approveTools(id, o.preset);
  setStatus(o.assistantId, id, "connected", null);
  db().prepare("UPDATE connections SET last_ok_at = ?, last_check_at = ? WHERE id = ?").run(t, t, id);
}

// ---------------------------------------------------------------------------
// Shopify
// ---------------------------------------------------------------------------

export const shopifyInput = z.object({
  shop: z.string().trim().min(4).max(253),
  country: z
    .string()
    .trim()
    .regex(/^[A-Za-z]{2}$/, "Use a two-letter country code, e.g. IN")
    .transform((s) => s.toUpperCase())
    .default("IN"),
});

/**
 * Connects (or reconnects) the assistant's Shopify store: checks it's a Shopify storefront, runs a test
 * search, and approves the tools Filewell calls as they are now. One store per assistant.
 */
export async function connectShopify(assistantId: string, userId: string, input: z.infer<typeof shopifyInput>) {
  const shop = shopify.normalizeShop(input.shop);
  if (!shop) throw new HttpError(400, "Enter the store's web address, for example yourstore.myshopify.com");
  let found;
  try {
    found = await shopify.inspectStore(shop, input.country);
  } catch (e) {
    if (e instanceof shopify.ShopifySetupError) throw new HttpError(400, e.message);
    throw e;
  }
  const existing = presetConnection(assistantId, shopify.PRESET);
  saveConnection({
    assistantId,
    userId,
    preset: shopify.shopifyPreset,
    label: `Shopify (${shop})`,
    account: shop,
    config: { shop, country: input.country, currency: found.currency },
    tools: found.tools,
    reset: !!existing && shopify.parseConfig(existing.config_json)?.shop !== shop,
  });
  return integrationsSetup(assistantId);
}

/** "Check again" after Shopify changed its tools: a live test, then the current tools are approved. */
export async function recheckShopify(assistantId: string) {
  const c = presetConnection(assistantId, shopify.PRESET);
  const cfg = c ? shopify.parseConfig(c.config_json) : null;
  if (!c || !cfg) throw new HttpError(409, "No Shopify store connected");
  return connectShopify(assistantId, c.created_by || "", { shop: cfg.shop, country: cfg.country });
}

// ---------------------------------------------------------------------------
// Razorpay
// ---------------------------------------------------------------------------

const settings = {
  max_amount: z.number().int().min(1).max(1_000_000).optional(),
  expiry_days: z.number().int().min(1).max(90).optional(),
};

export const razorpayInput = z.object({
  key_id: z.string().trim().max(64),
  key_secret: z.string().trim().min(8).max(128),
  ...settings,
});

export const razorpaySettingsInput = z.object({ ...settings, enabled: z.boolean().optional() });

function razorpaySetupError(e: unknown): never {
  if (e instanceof McpError) {
    if (e.authFailed) throw new HttpError(400, "Razorpay didn't accept that key. Check the Key ID and Key Secret (Dashboard → Account & Settings → API Keys).");
    if (e.kind === "network") throw new HttpError(502, "Couldn't reach Razorpay. Try again in a minute.");
    throw new HttpError(502, `Razorpay answered with an error (${e.message}).`);
  }
  throw e;
}

/** Connects a Razorpay account with an API key: checks the key and the tools, then stores the key encrypted. */
export async function connectRazorpay(assistantId: string, userId: string, input: z.infer<typeof razorpayInput>) {
  const mode = razorpay.keyMode(input.key_id);
  if (!mode) throw new HttpError(400, "That isn't a Razorpay Key ID (it starts with rzp_test_ or rzp_live_)");
  let tools: McpTool[];
  try {
    tools = await razorpay.inspectAccount({ key_id: input.key_id, key_secret: input.key_secret });
  } catch (e) {
    razorpaySetupError(e);
  }
  const existing = presetConnection(assistantId, razorpay.PRESET);
  const old = existing ? razorpay.parseConfig(existing.config_json) : null;
  saveConnection({
    assistantId,
    userId,
    preset: razorpay.razorpayPreset,
    label: `Razorpay (${mode === "test" ? "test mode" : "live"})`,
    account: razorpay.keyHint(input.key_id),
    config: {
      mode,
      key_hint: razorpay.keyHint(input.key_id),
      max_amount: input.max_amount ?? old?.max_amount ?? razorpay.DEFAULT_MAX_AMOUNT,
      expiry_days: input.expiry_days ?? old?.expiry_days ?? razorpay.DEFAULT_EXPIRY_DAYS,
    } satisfies razorpay.RazorpayConfig,
    tools: { "/mcp": tools },
    secrets: { key_id: input.key_id, key_secret: input.key_secret },
    reset: !!existing,
  });
  return integrationsSetup(assistantId);
}

/** "Check again" with the stored key (after a tool change, or once the owner fixed the key in Razorpay). */
export async function recheckRazorpay(assistantId: string) {
  const c = presetConnection(assistantId, razorpay.PRESET);
  const s = c ? readSecrets<razorpay.RazorpaySecrets>(c) : null;
  if (!c || !s) throw new HttpError(409, "No Razorpay account connected");
  let tools: McpTool[];
  try {
    tools = await razorpay.inspectAccount(s);
  } catch (e) {
    razorpaySetupError(e);
  }
  recordTools(c, razorpay.razorpayPreset, { "/mcp": tools });
  approveTools(c.id, razorpay.razorpayPreset);
  setStatus(assistantId, c.id, "connected", null);
  db().prepare("UPDATE connections SET consecutive_failures = 0, last_ok_at = ?, last_check_at = ? WHERE id = ?").run(now(), now(), c.id);
  return integrationsSetup(assistantId);
}

/**
 * Turns a connected integration off (its tools disappear; the key and settings are kept) or back on.
 * Turning on runs the same live check as "Check again", so a broken connection doesn't go live.
 */
export async function setIntegrationEnabled(assistantId: string, preset: string, enabled: boolean) {
  const c = presetConnection(assistantId, preset);
  if (!c) throw new HttpError(409, "Connect it first");
  if (!enabled) {
    setStatus(assistantId, c.id, "disabled", "Turned off by the owner");
    return integrationsSetup(assistantId);
  }
  if (c.status !== "disabled") return integrationsSetup(assistantId);
  return preset === shopify.PRESET ? recheckShopify(assistantId) : recheckRazorpay(assistantId);
}

export const enabledInput = z.object({ enabled: z.boolean() });

export function updateRazorpaySettings(assistantId: string, input: z.infer<typeof razorpaySettingsInput>) {
  const c = presetConnection(assistantId, razorpay.PRESET);
  const cfg = c ? razorpay.parseConfig(c.config_json) : null;
  if (!c || !cfg) throw new HttpError(409, "No Razorpay account connected");
  const { enabled: _, ...limits } = input;
  const next = { ...cfg, ...Object.fromEntries(Object.entries(limits).filter(([, v]) => v !== undefined)) };
  db().prepare("UPDATE connections SET config_json = ?, updated_at = ? WHERE id = ? AND assistant_id = ?").run(JSON.stringify(next), now(), c.id, assistantId);
  return integrationsSetup(assistantId);
}

export const PRESETS_IDS = { shopify: shopify.PRESET, razorpay: razorpay.PRESET } as const;
