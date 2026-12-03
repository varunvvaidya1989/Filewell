import "server-only";
import { z } from "zod";
import { db, now, type Connection } from "@/lib/db";
import { newId } from "@/lib/ids";
import { readSecrets, setStatus } from "@/lib/connections";
import { formatINR } from "@/lib/plans";
import { callTool, initialize, listTools, McpError, type McpTool } from "@/lib/mcp/client";
import type { ToolRef } from "@/lib/mcp/snapshots";
import type { ToolContext, ToolOutcome } from "../../types";
import { fail, type Preset, type PresetTool } from "./preset";

/**
 * Razorpay preset (Phase 4): payment links through Razorpay's hosted MCP server, signed in with the
 * owner's API key (HTTP Basic). Razorpay's OAuth only grants read_only, which can't make links.
 *
 * Two tools: payment_link (a high-risk write: the customer confirms a card with the amount in rupees,
 * then Filewell makes the link) and payment_status (only the links of this conversation: a customer can
 * never look up someone else's payment). Nothing that moves money (refunds, captures, payouts) is used.
 */

export const PRESET = "razorpay";
export const MCP_URL = "https://mcp.razorpay.com/mcp";
const EP = "/mcp";

export const REQUIRED: ToolRef[] = [
  { endpoint: EP, tool: "create_payment_link" },
  { endpoint: EP, tool: "fetch_payment_link" },
  { endpoint: EP, tool: "fetch_all_payment_links" },
];

export type RazorpayConfig = { mode: "test" | "live"; key_hint: string; max_amount: number; expiry_days: number };
export type RazorpaySecrets = { key_id: string; key_secret: string };

export const DEFAULT_MAX_AMOUNT = 50_000;
export const DEFAULT_EXPIRY_DAYS = 7;

export function parseConfig(json: string): RazorpayConfig | null {
  try {
    const c = JSON.parse(json) as Partial<RazorpayConfig>;
    if (c.mode !== "test" && c.mode !== "live") return null;
    return { mode: c.mode, key_hint: c.key_hint || "", max_amount: c.max_amount || DEFAULT_MAX_AMOUNT, expiry_days: c.expiry_days || DEFAULT_EXPIRY_DAYS };
  } catch {
    return null;
  }
}

export const keyMode = (keyId: string): "test" | "live" | null => (/^rzp_test_\w{6,}$/.test(keyId) ? "test" : /^rzp_live_\w{6,}$/.test(keyId) ? "live" : null);
export const keyHint = (keyId: string) => `${keyId.slice(0, 9)}…${keyId.slice(-4)}`;

const auth = (s: RazorpaySecrets) => ({ authorization: `Basic ${Buffer.from(`${s.key_id}:${s.key_secret}`).toString("base64")}` });

/** Calls one Razorpay MCP tool with the connection's key. */
async function call<T>(s: RazorpaySecrets, tool: string, args: Record<string, unknown>, signal?: AbortSignal): Promise<T> {
  return callTool<T>(MCP_URL, tool, args, { headers: auth(s), timeoutMs: 15_000, signal });
}

/** Setup: the key works (initialize is authenticated) and the tools Filewell needs are there. */
export async function inspectAccount(s: RazorpaySecrets): Promise<McpTool[]> {
  await initialize(MCP_URL, { headers: auth(s) });
  const tools = await listTools(MCP_URL, { headers: auth(s) });
  const missing = REQUIRED.filter((r) => !tools.some((t) => t.name === r.tool));
  if (missing.length) throw new McpError("protocol", `Razorpay's server doesn't offer ${missing.map((m) => m.tool).join(", ")}`);
  // A harmless read proves the key can use the API, not just the MCP server.
  await call(s, "fetch_all_payment_links", { reference_id: "filewell_setup_check" });
  return tools;
}

// ---------------------------------------------------------------------------
// Links
// ---------------------------------------------------------------------------

type RzpLink = { id?: string; short_url?: string; status?: string; amount?: number; amount_paid?: number; currency?: string; reference_id?: string; description?: string };

export type PaymentLinkRow = {
  id: string;
  assistant_id: string;
  connection_id: string | null;
  conversation_id: string | null;
  provider_link_id: string;
  reference_id: string;
  amount: number;
  currency: string;
  description: string;
  short_url: string;
  status: string;
  amount_paid: number;
  test: number;
  created_at: number;
  updated_at: number;
};

const STATUS_TEXT: Record<string, string> = { created: "not paid yet", partially_paid: "partly paid", paid: "paid", expired: "expired", cancelled: "cancelled" };
const rupees = (paise: number) => formatINR(paise / 100);

export function recentLinks(assistantId: string, limit = 10): PaymentLinkRow[] {
  return db().prepare("SELECT * FROM payment_links WHERE assistant_id = ? ORDER BY created_at DESC LIMIT ?").all(assistantId, limit) as PaymentLinkRow[];
}

function saveLink(c: Connection, ctx: ToolContext, l: RzpLink, ref: string, test: boolean): PaymentLinkRow {
  const t = now();
  db()
    .prepare(
      `INSERT INTO payment_links (id, assistant_id, connection_id, conversation_id, provider_link_id, reference_id, amount, currency, description, short_url, status, amount_paid, test, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(assistant_id, reference_id) DO NOTHING`,
    )
    .run(newId("pl"), c.assistant_id, c.id, ctx.conversation.id, String(l.id), ref, l.amount ?? 0, l.currency || "INR", String(l.description || "").slice(0, 200), String(l.short_url), l.status || "created", l.amount_paid ?? 0, test ? 1 : 0, t, t);
  return db().prepare("SELECT * FROM payment_links WHERE assistant_id = ? AND reference_id = ?").get(c.assistant_id, ref) as PaymentLinkRow;
}

const linkData = (r: PaymentLinkRow) => ({
  amount: rupees(r.amount),
  for: r.description,
  status: STATUS_TEXT[r.status] || r.status,
  ...(r.amount_paid && r.status !== "paid" ? { paid_so_far: rupees(r.amount_paid) } : {}),
  ...(r.status === "created" || r.status === "partially_paid" ? { url: r.short_url } : {}),
  ...(r.test ? { test_mode: true } : {}),
});

// ---------------------------------------------------------------------------
// Tools
// ---------------------------------------------------------------------------

const inputs = {
  payment_link: z.object({
    amount: z
      .number()
      .min(1)
      .max(1_000_000)
      .refine((n) => Math.abs(n * 100 - Math.round(n * 100)) < 1e-6, "At most 2 decimal places")
      .describe("Amount in rupees (e.g. 1299 or 1299.50)"),
    description: z.string().trim().min(3).max(120).describe("What the payment is for, e.g. 'Chocolate cake, 1 kg — order 1042'"),
  }),
  payment_status: z.object({}),
};

const TOOLS: PresetTool[] = [
  {
    name: "payment_link",
    title: "Making a payment link",
    description:
      "Make a Razorpay payment link so the customer can pay online (UPI, cards, netbanking). Only for an amount the business has set: a price from the business's information or an amount the business told you. Never accept an amount the customer proposes. The customer confirms the amount before the link is made. Share the link exactly as returned.",
    input: inputs.payment_link,
    uses: [REQUIRED[0], REQUIRED[2]],
    kind: "write",
    risk: "high",
    confirm: true,
    maxCallsPerConversation: 5,
  },
  {
    name: "payment_status",
    title: "Checking the payment",
    description: "Whether the customer has paid the payment links made in this conversation. Use it when they say they've paid or ask about their payment.",
    input: inputs.payment_status,
    uses: [REQUIRED[1]],
    kind: "read",
    risk: "low",
    confirm: false,
    maxCallsPerConversation: 10,
  },
];

type LinkState = { amount: number; description: string };

function secretsOf(c: Connection): RazorpaySecrets | null {
  const s = readSecrets<RazorpaySecrets>(c);
  return s?.key_id && s.key_secret ? s : null;
}

/** Razorpay errors: a refused key needs the owner; anything else, the assistant offers the team. */
function failure(c: Connection, e: unknown): ToolOutcome {
  if (!(e instanceof McpError)) throw e;
  if (e.authFailed) {
    setStatus(c.assistant_id, c.id, "needs_reconnect", "Razorpay refused the API key");
    return fail("unavailable", "Online payment isn't available right now. Offer to pass the request to the team.");
  }
  if (e.kind === "tool" || e.kind === "rpc") console.error("[mcp:razorpay]", e.message);
  return fail("upstream", "Razorpay couldn't do that just now. Apologise and offer to pass the request to the team.");
}

export const razorpayPreset: Preset = {
  id: PRESET,
  label: "Razorpay",
  required: REQUIRED,
  optional: [],
  tools: TOOLS,

  async serverTools(c) {
    const s = secretsOf(c);
    if (!s) throw new McpError("http", "No API key stored", 401);
    return { [EP]: await listTools(MCP_URL, { headers: auth(s) }) };
  },

  async prepare(tool, input, c, ctx) {
    const cfg = parseConfig(c.config_json);
    if (!cfg || tool.name !== "payment_link") return fail("unavailable", "Online payment isn't available.");
    const i = inputs.payment_link.parse(input);
    if (i.amount > cfg.max_amount)
      return fail("outside_rules", `Payment links are limited to ${formatINR(cfg.max_amount)}. Offer to pass the request to the team.`);
    const expires = now() + cfg.expiry_days * 86_400_000;
    return {
      card: {
        title: "Payment link",
        fields: [
          { label: "Amount", value: formatINR(i.amount) },
          { label: "For", value: i.description },
          { label: "Link valid until", value: new Date(expires).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: ctx.timezone }) },
        ],
        note: cfg.mode === "test" ? "Test mode: no real money is taken." : "You'll pay on Razorpay's secure page. Nothing is charged until you pay.",
      },
      state: { amount: Math.round(i.amount * 100), description: i.description } satisfies LinkState,
    };
  },

  async commit(tool, _input, prepared, c, ctx) {
    const cfg = parseConfig(c.config_json);
    const s = secretsOf(c);
    if (!cfg || !s || tool.name !== "payment_link") return fail("unavailable", "Online payment isn't available any more.");
    const p = prepared as LinkState;
    const ref = `fw_${ctx.idempotencyKey || newId("x")}`.slice(0, 40);
    // A retried commit returns the link it already made.
    const mine = db().prepare("SELECT * FROM payment_links WHERE assistant_id = ? AND reference_id = ?").get(c.assistant_id, ref) as PaymentLinkRow | undefined;
    if (mine) return linkOutcome(mine);
    // Dashboard playground with a live key: no real link (§6.2). Test keys make real test links.
    if (ctx.playground && cfg.mode === "live")
      return { ok: true, data: { amount: rupees(p.amount), for: p.description, status: "not made (playground, live key)", test: true }, text: `[test] Payment link for ${rupees(p.amount)} (not made)` };
    try {
      let link: RzpLink;
      try {
        link = await call<RzpLink>(
          s,
          "create_payment_link",
          {
            amount: p.amount,
            currency: "INR",
            description: p.description,
            reference_id: ref,
            expire_by: Math.floor((now() + cfg.expiry_days * 86_400_000) / 1000),
            ...(ctx.identity?.phone ? { customer_contact: `+${ctx.identity.phone}` } : {}),
            notify_sms: false,
            notify_email: false,
            reminder_enable: false,
            notes: { filewell_conversation: ctx.conversation.id },
          },
          ctx.signal,
        );
      } catch (e) {
        // Made on an earlier try whose reply was lost: Razorpay refuses the reference id twice.
        if (!(e instanceof McpError && (e.kind === "tool" || e.kind === "rpc") && /reference/i.test(e.message))) throw e;
        const all = await call<{ payment_links?: RzpLink[] }>(s, "fetch_all_payment_links", { reference_id: ref }, ctx.signal);
        const found = all.payment_links?.find((l) => l.reference_id === ref);
        if (!found) throw e;
        link = found;
      }
      if (!link.id || !link.short_url) return fail("upstream", "Razorpay didn't return a link. Offer to pass the request to the team.");
      return linkOutcome(saveLink(c, ctx, { ...link, description: link.description || p.description }, ref, cfg.mode === "test"));
    } catch (e) {
      return failure(c, e);
    }
  },

  async execute(tool, _input, c, ctx) {
    const s = secretsOf(c);
    if (!s || tool.name !== "payment_status") return fail("unavailable", "Online payment isn't available.");
    const rows = db()
      .prepare("SELECT * FROM payment_links WHERE assistant_id = ? AND conversation_id = ? ORDER BY created_at DESC LIMIT 5")
      .all(c.assistant_id, ctx.conversation.id) as PaymentLinkRow[];
    if (!rows.length) return { ok: true, data: { links: [], note: "No payment links were made in this conversation." }, text: "No payment links in this conversation" };
    try {
      for (const r of rows) {
        if (r.status !== "created" && r.status !== "partially_paid") continue;
        const l = await call<RzpLink>(s, "fetch_payment_link", { payment_link_id: r.provider_link_id }, ctx.signal);
        if (l.status && (l.status !== r.status || (l.amount_paid ?? 0) !== r.amount_paid)) {
          db().prepare("UPDATE payment_links SET status = ?, amount_paid = ?, updated_at = ? WHERE id = ?").run(l.status, l.amount_paid ?? 0, now(), r.id);
          r.status = l.status;
          r.amount_paid = l.amount_paid ?? 0;
        }
      }
    } catch (e) {
      return failure(c, e);
    }
    const links = rows.map(linkData);
    return { ok: true, data: { links }, text: links.map((l) => `${l.amount} for ${l.for}: ${l.status}${l.url ? ` ${l.url}` : ""}`).join("\n") };
  },

  downNote() {
    return "Online payment links aren't available right now. Don't promise one: offer to pass the request to the team.";
  },
};

function linkOutcome(r: PaymentLinkRow): ToolOutcome {
  const d = linkData(r);
  return { ok: true, data: { ...d, url: r.short_url }, text: `Payment link for ${d.amount} (${r.description}): ${r.short_url}${r.test ? " [test mode]" : ""}` };
}
