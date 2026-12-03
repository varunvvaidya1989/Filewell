import "server-only";
import { z } from "zod";
import { agentProfileUrl } from "@/lib/ucp";
import { callTool, initialize, listTools, McpError, type McpTool } from "@/lib/mcp/client";
import type { ToolRef } from "@/lib/mcp/snapshots";
import { fail, type Preset } from "./preset";

/**
 * Shopify Storefront preset (Phase 4). Every Shopify store serves public MCP servers with no sign-in:
 *  - /api/ucp/mcp (Universal Commerce Protocol): catalog search and product lookup (also carts and
 *    checkout, which Filewell does not use);
 *  - /api/mcp: the store's policies and FAQs.
 * The model never sees Shopify's tools. It gets four Filewell tools with fixed descriptions and small
 * schemas; Filewell code calls Shopify with inputs it builds, and trims the (large) results. All four
 * are reads: a checkout link is a Shopify cart permalink built in code, and the customer pays on the
 * store's own checkout page. Nothing that can take a payment (complete_checkout) is ever called.
 */

export const PRESET = "shopify_storefront";
export const UCP_PATH = "/api/ucp/mcp";
export const LEGACY_PATH = "/api/mcp";

/** Tools Filewell calls. search_catalog and get_product are required; policies is used if the store has it. */
export const REQUIRED: ToolRef[] = [
  { endpoint: UCP_PATH, tool: "search_catalog" },
  { endpoint: UCP_PATH, tool: "get_product" },
];
export const OPTIONAL: ToolRef[] = [{ endpoint: LEGACY_PATH, tool: "search_shop_policies_and_faqs" }];

export type ShopifyConfig = { shop: string; country: string; currency: string | null };

export function parseConfig(json: string): ShopifyConfig | null {
  try {
    const c = JSON.parse(json) as Partial<ShopifyConfig>;
    return typeof c.shop === "string" && c.shop ? { shop: c.shop, country: c.country || "IN", currency: c.currency ?? null } : null;
  } catch {
    return null;
  }
}

/** 'https://Shop.example.com/collections/x' → 'shop.example.com'. Null if it isn't a public host name. */
export function normalizeShop(input: string): string | null {
  let s = input.trim().toLowerCase();
  s = s.replace(/^https?:\/\//, "").split(/[/?#]/)[0].replace(/\.$/, "");
  if (s.includes("@") || s.includes(":")) return null;
  if (!/^(?=.{4,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(s)) return null;
  return s;
}

export const endpointUrl = (shop: string, path: string) => `https://${shop}${path}`;

const ucpMeta = () => ({ "ucp-agent": { profile: agentProfileUrl() } });

// ---------------------------------------------------------------------------
// Money and text
// ---------------------------------------------------------------------------

type Money = { amount?: number; currency?: string };

/** Decimal places of a currency (2 for INR and USD, 0 for JPY). */
export function minorDigits(currency: string): number {
  try {
    return new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2;
  } catch {
    return 2;
  }
}

/** {amount: 129900, currency: 'INR'} → '₹1,299'. Shopify sends integer minor units. */
export function money(m: Money | undefined): string | null {
  if (!m || typeof m.amount !== "number" || typeof m.currency !== "string") return null;
  try {
    const d = minorDigits(m.currency);
    const v = m.amount / 10 ** d;
    const frac = Number.isInteger(v) ? 0 : d;
    return new Intl.NumberFormat("en-IN", { style: "currency", currency: m.currency, minimumFractionDigits: frac, maximumFractionDigits: frac }).format(v);
  } catch {
    return null;
  }
}

function range(r: { min?: Money; max?: Money } | undefined): string | null {
  const lo = money(r?.min), hi = money(r?.max);
  if (!lo) return hi;
  return hi && hi !== lo ? `${lo}–${hi}` : lo;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", apos: "'", nbsp: " " };

/** Product description HTML → plain text, capped. */
export function htmlText(html: unknown, max = 600): string {
  if (typeof html !== "string") return "";
  const t = html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>|<\/p>|<\/li>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&(#39|[a-z]+);/gi, (m, e: string) => ENTITIES[e.toLowerCase()] ?? m)
    .replace(/[ \t]+/g, " ")
    .replace(/\s*\n\s*/g, "\n")
    .trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

const clip = (s: unknown, n = 160) => (typeof s === "string" ? (s.length > n ? `${s.slice(0, n - 1)}…` : s) : "");

// ---------------------------------------------------------------------------
// Results, trimmed
// ---------------------------------------------------------------------------

type UcpVariant = { id?: string; title?: string; price?: Money; availability?: { available?: boolean }; options?: { name?: string; label?: string }[] };
type UcpProduct = {
  id?: string;
  title?: string;
  description?: { html?: string };
  url?: string;
  price_range?: { min?: Money; max?: Money };
  variants?: UcpVariant[];
  options?: { name?: string; values?: { label?: string }[] }[];
  selected?: { name?: string; label?: string }[];
};

const MAX_VARIANTS = 10;

/** Ids without the 'gid://shopify/…/' prefix: shorter for the model; the tools accept either form. */
const numeric = (id: string) => id.replace(/^gid:\/\/shopify\/(Product|ProductVariant)\//, "");

/** A variant, compact: the price only when it differs from the product's own price. */
function variant(v: UcpVariant, productPrice?: string | null) {
  const price = money(v.price);
  return { variant_id: numeric(String(v.id || "")), title: clip(v.title, 80), ...(price && price !== productPrice ? { price } : {}), available: v.availability?.available !== false };
}

function optionsText(p: UcpProduct): string {
  return (p.options || [])
    .slice(0, 4)
    .map((o) => {
      const vals = (o.values || []).map((x) => x.label).filter(Boolean) as string[];
      return `${clip(o.name, 40)}: ${vals.slice(0, 20).join(", ")}${vals.length > 20 ? ", …" : ""}`;
    })
    .join("; ");
}

export function productSummary(p: UcpProduct) {
  const vs = (p.variants || []).filter((v) => v.id);
  const price = range(p.price_range);
  return {
    product_id: numeric(String(p.id || "")),
    title: clip(p.title, 160),
    price,
    url: typeof p.url === "string" ? p.url : undefined,
    options: optionsText(p) || undefined,
    variants: vs.slice(0, MAX_VARIANTS).map((v) => variant(v, price)),
    ...(vs.length > MAX_VARIANTS ? { more_variants: vs.length - MAX_VARIANTS } : {}),
  };
}

/** Evidence text for the output check and the leak detector: what the store said, briefly. */
function productLine(s: ReturnType<typeof productSummary>): string {
  const inStock = s.variants.filter((v) => v.available).map((v) => v.title).filter(Boolean);
  return [s.title, s.price, s.url, s.options, inStock.length ? `in stock: ${inStock.join(", ")}` : s.variants.length ? "out of stock" : ""].filter(Boolean).join(" — ");
}

// ---------------------------------------------------------------------------
// Model-facing tools
// ---------------------------------------------------------------------------

const productId = z
  .string()
  .trim()
  .regex(/^(gid:\/\/shopify\/Product\/)?\d{1,20}$/, "Use a product_id from search_products")
  .describe("product_id from search_products");
const variantId = z
  .string()
  .trim()
  .regex(/^(gid:\/\/shopify\/ProductVariant\/)?\d{1,20}$/, "Use a variant_id from search_products or get_product");

export const inputs = {
  search_products: z.object({
    query: z.string().trim().min(1).max(200).describe("What the customer is looking for, in a few words (e.g. 'wool sneakers', 'gift box')"),
    min_price: z.number().min(0).optional().describe("Lowest price in the store's currency (whole units, e.g. 500 for ₹500)"),
    max_price: z.number().min(0).optional().describe("Highest price in the store's currency (whole units)"),
    include_out_of_stock: z.boolean().optional().describe("Also list products that are sold out (default: no)"),
  }),
  get_product: z.object({
    product_id: productId,
    options: z
      .record(z.string().trim().min(1).max(40), z.string().trim().min(1).max(60))
      .optional()
      .describe('Options the customer picked, e.g. {"Size": "9", "Color": "Blue"}, to check that exact variant\'s price and stock'),
  }),
  store_policies: z.object({
    question: z.string().trim().min(2).max(300).describe("The customer's question about returns, refunds, shipping, contact details or other store policies"),
    policy_types: z
      .array(z.enum(["refund", "shipping", "privacy", "terms_of_service", "terms_of_sale", "subscription", "legal_notice", "contact"]))
      .max(4)
      .optional()
      .describe("Policies the question touches, e.g. ['refund'] for returns"),
  }),
  checkout_link: z.object({
    items: z
      .array(z.object({ variant_id: variantId.describe("variant_id from search_products or get_product"), quantity: z.number().int().min(1).max(10) }))
      .min(1)
      .max(10),
  }),
};

export type ToolName = keyof typeof inputs;

export const TOOLS: { name: ToolName; title: string; description: string; uses: ToolRef[] }[] = [
  {
    name: "search_products",
    title: "Searching the store",
    description:
      "Search the business's online store (live from Shopify) for products: what's sold, prices, sizes, colours and stock. Prices are already in the store's currency: quote them exactly as given. Only mention products this returns, and share a product's url when the customer wants to see it.",
    uses: [REQUIRED[0]],
  },
  {
    name: "get_product",
    title: "Checking the product",
    description:
      "Details of one product from search_products. To check whether a particular size or colour is in stock and its price, pass the customer's choice in options (option names as shown in search_products).",
    uses: [REQUIRED[1]],
  },
  {
    name: "store_policies",
    title: "Checking store policies",
    description: "The store's own answers about returns, refunds, exchanges, shipping, delivery, contact details and other policies. Prefer this over guessing.",
    uses: [OPTIONAL[0]],
  },
  {
    name: "checkout_link",
    title: "Making a checkout link",
    description:
      "Make a checkout link for items the customer wants to buy, using variant_id values (of variants that are available) from search_products or get_product and the quantities they asked for. The customer pays on the store's own checkout page; nothing is ordered until they do. Share the link exactly as returned.",
    uses: [],
  },
];

export type Outcome = { data: unknown; text: string };

/** Runs one Filewell tool against the store. Throws McpError for Shopify problems. */
export async function run(name: ToolName, input: Record<string, unknown>, cfg: ShopifyConfig, signal?: AbortSignal): Promise<Outcome> {
  const ucp = endpointUrl(cfg.shop, UCP_PATH);
  const opts = { timeoutMs: 12_000, maxBytes: 3_000_000, signal };
  const context = { address_country: cfg.country };

  if (name === "search_products") {
    const i = input as z.infer<typeof inputs.search_products>;
    const scale = 10 ** minorDigits(cfg.currency || "INR");
    const price = i.min_price != null || i.max_price != null ? { ...(i.min_price != null ? { min: Math.round(i.min_price * scale) } : {}), ...(i.max_price != null ? { max: Math.round(i.max_price * scale) } : {}) } : undefined;
    const r = await callTool<{ products?: UcpProduct[]; pagination?: { has_next_page?: boolean } }>(
      ucp,
      "search_catalog",
      { meta: ucpMeta(), catalog: { query: i.query, context, filters: { available: !i.include_out_of_stock, ...(price ? { price } : {}) }, pagination: { limit: 5 } } },
      opts,
    );
    const products = (r.products || []).slice(0, 5).map(productSummary);
    return {
      data: { products, ...(r.pagination?.has_next_page ? { more_available: true } : {}), ...(products.length ? {} : { note: "No matching products." }) },
      text: products.length ? products.map(productLine).join("\n") : `No products matched "${clip(i.query, 80)}"`,
    };
  }

  if (name === "get_product") {
    const i = input as z.infer<typeof inputs.get_product>;
    const selected = Object.entries(i.options || {}).map(([n, label]) => ({ name: n, label }));
    const r = await callTool<{ product?: UcpProduct }>(
      ucp,
      "get_product",
      { meta: ucpMeta(), catalog: { id: `gid://shopify/Product/${numeric(i.product_id)}`, context, ...(selected.length ? { selected } : {}) } },
      opts,
    );
    if (!r.product) return { data: { note: "Product not found." }, text: "Product not found" };
    const s = productSummary(r.product);
    const description = htmlText(r.product.description?.html);
    // With options picked, Shopify returns the matching variant; say whether the pick was matched.
    const chosen = selected.length ? r.product.variants?.[0] : undefined;
    const matched = chosen ? selected.every((o) => (chosen.options || []).some((x) => x.name?.toLowerCase() === o.name.toLowerCase() && x.label?.toLowerCase() === o.label.toLowerCase())) : undefined;
    const data = {
      ...s,
      description,
      ...(chosen ? { selected_variant: { ...variant(chosen), matches_requested_options: matched } } : {}),
    };
    const v = chosen ? variant(chosen) : null;
    const pick = v ? ` Selected: ${v.title}, ${v.price ?? s.price ?? ""}, ${v.available ? "in stock" : "out of stock"}${matched ? "" : " (not the exact options asked for)"}` : "";
    return { data, text: `${productLine(s)}${description ? ` — ${description.slice(0, 300)}` : ""}${pick}` };
  }

  if (name === "store_policies") {
    const i = input as z.infer<typeof inputs.store_policies>;
    const r = await callTool<unknown>(endpointUrl(cfg.shop, LEGACY_PATH), "search_shop_policies_and_faqs", { query: i.question, ...(i.policy_types?.length ? { policy_types: i.policy_types } : {}) }, opts);
    const list = Array.isArray(r) ? r : r && typeof r === "object" && Array.isArray((r as { answers?: unknown[] }).answers) ? (r as { answers: unknown[] }).answers : [r];
    const answers = list.slice(0, 6).map((a) => {
      const o = (a && typeof a === "object" ? a : { answer: a }) as Record<string, unknown>;
      return { ...(o.question ? { question: clip(o.question, 200) } : {}), answer: htmlText(o.answer ?? o.body ?? o.text ?? JSON.stringify(o), 1200), ...(typeof o.url === "string" ? { url: o.url } : {}) };
    });
    return { data: { answers }, text: answers.map((a) => `${a.question ? `${a.question}: ` : ""}${a.answer}`).join("\n") };
  }

  // checkout_link: a Shopify cart permalink, https://{shop}/cart/{variant}:{qty},...
  const i = input as z.infer<typeof inputs.checkout_link>;
  const merged = new Map<string, number>();
  for (const it of i.items) merged.set(numeric(it.variant_id), Math.min(10, (merged.get(numeric(it.variant_id)) || 0) + it.quantity));
  const url = `https://${cfg.shop}/cart/${[...merged].map(([v, q]) => `${v}:${q}`).join(",")}`;
  return { data: { url, note: "The customer finishes the order and pays on this page." }, text: `Checkout link: ${url}` };
}

/**
 * What the owner is connecting: checks the address really is a Shopify storefront, lists the tools
 * Filewell needs, and runs one search (which also proves the agent profile is accepted).
 */
export async function inspectStore(shop: string, country: string): Promise<{ tools: Record<string, McpTool[]>; currency: string | null; serverName: string }> {
  const ucp = endpointUrl(shop, UCP_PATH);
  let serverName = "";
  try {
    serverName = (await initialize(ucp)).serverInfo?.name || "";
  } catch (e) {
    throw setupError(e);
  }
  const tools: Record<string, McpTool[]> = {};
  try {
    tools[UCP_PATH] = await listTools(ucp);
  } catch (e) {
    throw setupError(e);
  }
  try {
    tools[LEGACY_PATH] = await listTools(endpointUrl(shop, LEGACY_PATH));
  } catch {
    tools[LEGACY_PATH] = [];
  }
  const missing = REQUIRED.filter((r) => !tools[r.endpoint].some((t) => t.name === r.tool));
  if (missing.length) throw new ShopifySetupError(`This store's Shopify server doesn't offer ${missing.map((m) => m.tool).join(" and ")}. Check it's a Shopify store with Online Store enabled.`);
  let currency: string | null = null;
  try {
    const r = await callTool<{ products?: UcpProduct[] }>(ucp, "search_catalog", { meta: ucpMeta(), catalog: { query: "a", context: { address_country: country }, pagination: { limit: 1 } } });
    currency = r.products?.[0]?.price_range?.min?.currency || null;
  } catch (e) {
    throw setupError(e);
  }
  return { tools, currency, serverName };
}

export class ShopifySetupError extends Error {
  name = "ShopifySetupError";
}

function setupError(e: unknown): ShopifySetupError {
  if (!(e instanceof McpError)) return e as ShopifySetupError;
  if (e.kind === "redirect") return new ShopifySetupError("That address redirects somewhere else. Enter the exact address shoppers see, for example www.yourstore.com.");
  if (e.kind === "network") return new ShopifySetupError(`Couldn't reach that store (${e.message}). Check the address.`);
  if (e.kind === "http" && (e.status === 404 || e.status === 405)) return new ShopifySetupError("That address doesn't look like a Shopify store. Enter your store's web address, for example yourstore.myshopify.com.");
  if (e.kind === "rpc" && (e.data as { code?: string } | undefined)?.code?.includes("profile"))
    return new ShopifySetupError("The store couldn't read Filewell's agent profile. Check APP_URL is this server's public https address.");
  return new ShopifySetupError(`The store's Shopify server answered with an error (${e.message}).`);
}

// ---------------------------------------------------------------------------
// As a preset
// ---------------------------------------------------------------------------

export const shopifyPreset: Preset = {
  id: PRESET,
  label: "Shopify",
  required: REQUIRED,
  optional: OPTIONAL,
  tools: TOOLS.map((t) => ({ ...t, input: inputs[t.name], kind: "read", risk: "low", confirm: false, maxCallsPerConversation: t.name === "checkout_link" ? 10 : 20 })),

  async serverTools(c) {
    const cfg = parseConfig(c.config_json);
    if (!cfg) return {};
    const out: Record<string, McpTool[]> = { [UCP_PATH]: await listTools(endpointUrl(cfg.shop, UCP_PATH)) };
    try {
      out[LEGACY_PATH] = await listTools(endpointUrl(cfg.shop, LEGACY_PATH));
    } catch (e) {
      if (!(e instanceof McpError)) throw e;
      out[LEGACY_PATH] = [];
    }
    return out;
  },

  async execute(tool, input, c, ctx) {
    const cfg = parseConfig(c.config_json);
    if (!cfg || !(tool.name in inputs)) return fail("unavailable", "The online store isn't available.");
    const r = await run(tool.name as ToolName, input, cfg, ctx.signal);
    return { ok: true, data: r.data, text: r.text };
  },

  downNote(c) {
    const shop = parseConfig(c.config_json)?.shop;
    return `The online store can't be checked right now. Don't guess products, prices or stock: offer to pass the question to the team${shop ? ` or share the store's website, https://${shop}` : ""}.`;
  },
};
