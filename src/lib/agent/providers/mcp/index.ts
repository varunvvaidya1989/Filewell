import "server-only";
import { db, type Assistant, type Connection } from "@/lib/db";
import { getConnectionFor, recordResult, setStatus, usable } from "@/lib/connections";
import { McpError } from "@/lib/mcp/client";
import type { Channel, Prepared, ToolContext, ToolFailure, ToolMeta, ToolOutcome, ToolProvider } from "../../types";
import { fail, offeredTools, type Preset, type PresetTool } from "./preset";
import { shopifyPreset } from "./shopify";
import { razorpayPreset } from "./razorpay";

/**
 * MCP presets as tools (Phase 4): Shopify Storefront and Razorpay. The model sees Filewell's own tool
 * descriptions and schemas, never the server's; a tool is offered only while the server tools it calls
 * still match what was approved (tool_snapshots), and while the connection is healthy.
 */

export const PRESETS: Record<string, Preset> = { [shopifyPreset.id]: shopifyPreset, [razorpayPreset.id]: razorpayPreset };

function mcpConnections(assistantId: string): Connection[] {
  return db().prepare("SELECT * FROM connections WHERE assistant_id = ? AND provider = 'mcp' AND purpose = 'mcp' ORDER BY created_at").all(assistantId) as Connection[];
}

/** Tool keys: mcp.<connection id>.<tool name>. */
function resolve(meta: ToolMeta, ctx: Pick<ToolContext, "assistant">): { c: Connection; p: Preset; t: PresetTool } | null {
  const [, connectionId, name] = meta.key.split(".");
  const c = getConnectionFor(ctx.assistant.id, connectionId, "mcp");
  const p = c?.preset ? PRESETS[c.preset] : undefined;
  const t = p?.tools.find((x) => x.name === name);
  return c && p && t && usable(c.status) ? { c, p, t } : null;
}

/** Server trouble counts against the connection; a refused key or a vanished tool goes to the owner. */
function onError(c: Connection, key: string, e: unknown): ToolFailure {
  if (!(e instanceof McpError)) throw e;
  if (e.authFailed) setStatus(c.assistant_id, c.id, "needs_reconnect", e.message);
  else if (e.serverFault) recordResult(c.assistant_id, c.id, false, e.message);
  if (e.kind === "rpc" && /tool not found/i.test(`${e.message} ${JSON.stringify(e.data ?? "")}`)) setStatus(c.assistant_id, c.id, "needs_review", "A tool Filewell uses is no longer offered");
  else if (e.kind === "rpc" || e.kind === "tool") console.error(`[mcp:${key}]`, e.message, JSON.stringify(e.data ?? "").slice(0, 300));
  return fail("unavailable", "That service couldn't answer just now. Apologise, and offer to pass the question to the team.");
}

const done = (c: Connection, r: ToolOutcome) => {
  if (r.ok) recordResult(c.assistant_id, c.id, true);
  return r;
};

export const mcpProvider: ToolProvider = {
  id: "mcp",

  listTools({ assistant, channel }: { assistant: Assistant; channel: Channel }) {
    const out: ToolMeta[] = [];
    for (const c of mcpConnections(assistant.id)) {
      const p = c.preset ? PRESETS[c.preset] : undefined;
      if (!p || !usable(c.status)) continue;
      for (const t of offeredTools(p, c)) {
        if (t.channels && !t.channels.includes(channel)) continue;
        out.push({
          key: `mcp.${c.id}.${t.name}`,
          name: t.name,
          provider: "mcp",
          title: t.title,
          description: t.description,
          input: t.input,
          kind: t.kind,
          risk: t.risk,
          confirm: t.confirm,
          needsIdentity: "none",
          timeoutMs: 20_000,
          maxResultChars: 6_000,
          maxCallsPerConversation: t.maxCallsPerConversation,
        });
      }
    }
    return out;
  },

  notes({ assistant }) {
    return mcpConnections(assistant.id)
      .map((c) => ({ c, p: c.preset ? PRESETS[c.preset] : undefined }))
      // Turned off by the owner: the assistant simply doesn't have it, so there's nothing to explain.
      .filter(({ c, p }) => p && c.status !== "disabled" && (!usable(c.status) || !offeredTools(p, c).length))
      .map(({ c, p }) => p!.downNote(c));
  },

  async execute(meta, input, ctx): Promise<ToolOutcome> {
    const r = resolve(meta, ctx);
    if (!r) return fail("unavailable", "That service isn't available.");
    try {
      return done(r.c, await r.p.execute(r.t, input, r.c, ctx));
    } catch (e) {
      return onError(r.c, meta.key, e);
    }
  },

  async prepare(meta, input, ctx): Promise<Prepared | ToolFailure> {
    const r = resolve(meta, ctx);
    if (!r || !r.p.prepare) return fail("unavailable", "That service isn't available.");
    try {
      return await r.p.prepare(r.t, input, r.c, ctx);
    } catch (e) {
      return onError(r.c, meta.key, e);
    }
  },

  async commit(meta, input, prepared, ctx): Promise<ToolOutcome> {
    const r = resolve(meta, ctx);
    if (!r || !r.p.commit) return fail("unavailable", "That service isn't available any more.");
    try {
      return done(r.c, await r.p.commit(r.t, input, prepared, r.c, ctx));
    } catch (e) {
      return onError(r.c, meta.key, e);
    }
  },
};
