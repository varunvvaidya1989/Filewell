import "server-only";
import type { Connection } from "@/lib/db";
import { recordResult, setStatus } from "@/lib/connections";
import { McpError, type McpTool } from "@/lib/mcp/client";
import { approveSeen, drifted, recordSeen } from "@/lib/mcp/snapshots";
import { allRefs, watchedRefs, type Preset } from "./preset";
import { PRESETS } from ".";

/** Records what the server lists now for the tools the preset uses. */
export function recordTools(c: Pick<Connection, "id" | "assistant_id">, p: Preset, tools: Record<string, McpTool[]>) {
  const refs = allRefs(p);
  for (const endpoint of new Set(refs.map((r) => r.endpoint)))
    recordSeen({ assistantId: c.assistant_id, connectionId: c.id, endpoint, tools: tools[endpoint] || [], used: refs.filter((r) => r.endpoint === endpoint).map((r) => r.tool) });
}

/** Approves what was just recorded (owner connected or checked again). */
export function approveTools(connectionId: string, p: Preset) {
  approveSeen(connectionId, allRefs(p));
}

/**
 * Health check for an MCP connection: list the tools again and compare with what was approved.
 * A refused key → needs_reconnect; a changed or missing tool Filewell relies on → needs_review (owner
 * alert); unreachable → counts towards unreachable. Optional tools never approved don't count.
 */
export async function checkMcp(c: Connection): Promise<void> {
  const p = c.preset ? PRESETS[c.preset] : undefined;
  if (!p || c.status === "needs_reconnect" || c.status === "disabled") return;
  let tools: Record<string, McpTool[]>;
  try {
    tools = await p.serverTools(c);
  } catch (e) {
    if (!(e instanceof McpError)) throw e;
    if (e.authFailed) setStatus(c.assistant_id, c.id, "needs_reconnect", e.message);
    else recordResult(c.assistant_id, c.id, false, e.message);
    return;
  }
  recordTools(c, p, tools);
  const changed = drifted(c.id, watchedRefs(p, c));
  if (changed.length) setStatus(c.assistant_id, c.id, "needs_review", `Changed: ${changed.map((r) => r.tool).join(", ")}`);
  else recordResult(c.assistant_id, c.id, true);
}
