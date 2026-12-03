import "server-only";
import type { ToolSet } from "ai";
import { db } from "@/lib/db";
import type { Assistant } from "@/lib/db";
import { PROVIDERS } from "./providers";
import { wrapTool } from "./policy";
import type { Channel, ToolContext, ToolMeta, ToolProvider, TurnState } from "./types";

/**
 * Which tools exist for one turn. The set is built once and frozen: nothing a tool returns can add
 * or re-enable a tool. Tools are sorted by key and their descriptions are fixed, so the tool
 * definitions stay byte-identical between turns and the prompt cache keeps working.
 */

function disabledKeys(assistantId: string): Set<string> {
  const rows = db().prepare("SELECT tool_key FROM assistant_tools WHERE assistant_id = ? AND enabled = 0").all(assistantId) as { tool_key: string }[];
  return new Set(rows.map((r) => r.tool_key));
}

/** Hard rule (no override can weaken it): a high-risk write always needs the customer's confirmation. */
export function effectiveMeta(meta: ToolMeta): ToolMeta {
  return meta.kind === "write" && meta.risk === "high" ? { ...meta, confirm: true } : meta;
}

/** Tools available to an assistant on a channel, with their providers, sorted by key. */
export function availableTools(assistant: Assistant, channel: Channel): { meta: ToolMeta; provider: ToolProvider }[] {
  const off = disabledKeys(assistant.id);
  const out: { meta: ToolMeta; provider: ToolProvider }[] = [];
  for (const provider of PROVIDERS)
    for (const meta of provider.listTools({ assistant, channel })) {
      if (off.has(meta.key)) continue;
      if (meta.channels && !meta.channels.includes(channel)) continue;
      out.push({ meta: effectiveMeta(meta), provider });
    }
  out.sort((a, b) => (a.meta.key < b.meta.key ? -1 : a.meta.key > b.meta.key ? 1 : 0));
  // Model-facing names must be unique.
  const seen = new Set<string>();
  return out.filter(({ meta }) => (seen.has(meta.name) ? false : (seen.add(meta.name), true)));
}

/** Notes for the turn context about capabilities that are down this turn (fallback instructions). */
export function providerNotes(assistant: Assistant, channel: Channel): string[] {
  return PROVIDERS.flatMap((p) => p.notes?.({ assistant, channel }) ?? []);
}

/** One tool by key, for committing a confirmed write (the turn that proposed it has ended). */
export function findTool(assistant: Assistant, channel: Channel, key: string) {
  return availableTools(assistant, channel).find((t) => t.meta.key === key) || null;
}

export function buildTurnTools(ctx: ToolContext, gate: Promise<void>, turn: TurnState): { tools: ToolSet; metas: Map<string, ToolMeta> } {
  const tools: ToolSet = {};
  const metas = new Map<string, ToolMeta>();
  for (const { meta, provider } of availableTools(ctx.assistant, ctx.channel)) {
    tools[meta.name] = wrapTool(meta, provider, ctx, gate, turn);
    metas.set(meta.name, meta);
  }
  return { tools, metas };
}
