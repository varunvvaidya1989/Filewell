import "server-only";
import type { z } from "zod";
import type { Connection } from "@/lib/db";
import type { McpTool } from "@/lib/mcp/client";
import { approvedTools, drifted, type ToolRef } from "@/lib/mcp/snapshots";
import type { Channel, Prepared, ToolContext, ToolFailure, ToolKind, ToolOutcome, ToolRisk } from "../../types";

/**
 * An MCP preset: one service Filewell knows how to use through its MCP server (Shopify, Razorpay).
 * The model sees the preset's own tools, written by Filewell; the preset calls the server's tools with
 * inputs it builds. A Filewell tool is offered only while every server tool it uses is approved and
 * unchanged (tool_snapshots), so a server-side change can't silently change what the assistant does.
 */

export type PresetTool = {
  name: string;
  title: string;
  description: string;
  input: z.ZodObject;
  /** Server tools this Filewell tool calls. Empty: built in code (e.g. a Shopify cart link). */
  uses: ToolRef[];
  kind: ToolKind;
  risk: ToolRisk;
  confirm: boolean;
  maxCallsPerConversation: number;
  channels?: Channel[];
};

export interface Preset {
  id: string;
  /** Short name for messages ("Shopify", "Razorpay"). */
  label: string;
  /** Server tools the preset can't work without; missing or changed → the whole connection is off. */
  required: ToolRef[];
  /** Server tools some features use; a server without them just doesn't get those features. */
  optional: ToolRef[];
  tools: PresetTool[];
  /** Lists the server tools now, per endpoint (health check, setup). Throws McpError. */
  serverTools(c: Connection): Promise<Record<string, McpTool[]>>;
  execute(tool: PresetTool, input: Record<string, unknown>, c: Connection, ctx: ToolContext): Promise<ToolOutcome>;
  prepare?(tool: PresetTool, input: Record<string, unknown>, c: Connection, ctx: ToolContext): Promise<Prepared | ToolFailure>;
  commit?(tool: PresetTool, input: Record<string, unknown>, prepared: unknown, c: Connection, ctx: ToolContext): Promise<ToolOutcome>;
  /** Turn note when the connection is down: what the assistant should do instead. */
  downNote(c: Connection): string;
}

export const allRefs = (p: Preset) => [...p.required, ...p.optional];

const same = (a: ToolRef, b: ToolRef) => a.endpoint === b.endpoint && a.tool === b.tool;

/** The preset tools a connection can offer now. */
export function offeredTools(p: Preset, c: Connection): PresetTool[] {
  const approved = approvedTools(c.id);
  const has = (r: ToolRef) => approved.some((a) => same(a, r));
  if (!p.required.every(has) || drifted(c.id, p.required).length) return [];
  return p.tools.filter((t) => t.uses.every(has) && !drifted(c.id, t.uses).length);
}

/** Server tools to watch for drift: the required ones, and optional ones that were approved. */
export function watchedRefs(p: Preset, c: Connection): ToolRef[] {
  const approved = approvedTools(c.id);
  return allRefs(p).filter((r) => p.required.some((x) => same(x, r)) || approved.some((a) => same(a, r)));
}

export const fail = (code: ToolFailure["code"], message: string): ToolFailure => ({ ok: false, code, message });
