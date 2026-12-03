import "server-only";
import { db, now } from "@/lib/db";
import { toolFingerprint, type McpTool } from "./client";

/**
 * Approved MCP tool definitions per connection (§6.3 item 7). A health check records what the server
 * lists now; a tool Filewell relies on whose definition changed, or that disappeared, is drift and
 * takes the connection to needs_review until the owner checks it again.
 */

export type ToolRef = { endpoint: string; tool: string };

type Row = { endpoint: string; tool_name: string; fingerprint: string; approved_fingerprint: string | null };

const MAX_TOOL_JSON = 32_000;

/** Records the live definitions of the tools Filewell uses from one endpoint (others are ignored). */
export function recordSeen(o: { assistantId: string; connectionId: string; endpoint: string; tools: McpTool[]; used: string[] }) {
  const t = now();
  const stmt = db().prepare(
    `INSERT INTO tool_snapshots (connection_id, assistant_id, endpoint, tool_name, fingerprint, tool_json, seen_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(connection_id, endpoint, tool_name) DO UPDATE SET fingerprint = excluded.fingerprint, tool_json = excluded.tool_json, seen_at = excluded.seen_at`,
  );
  for (const tool of o.tools) {
    if (!o.used.includes(tool.name)) continue;
    const json = JSON.stringify({ name: tool.name, description: tool.description, inputSchema: tool.inputSchema, annotations: tool.annotations });
    stmt.run(o.connectionId, o.assistantId, o.endpoint, tool.name, toolFingerprint(tool), json.length > MAX_TOOL_JSON ? json.slice(0, MAX_TOOL_JSON) : json, t);
  }
  // A used tool that's no longer listed keeps its row but can't match: mark it gone.
  const listed = new Set(o.tools.map((x) => x.name));
  for (const name of o.used)
    if (!listed.has(name))
      db().prepare("UPDATE tool_snapshots SET fingerprint = 'missing', seen_at = ? WHERE connection_id = ? AND endpoint = ? AND tool_name = ?").run(t, o.connectionId, o.endpoint, name);
}

/** Approves what was last seen for these tools; a tool that's gone is forgotten (no longer approved). */
export function approveSeen(connectionId: string, refs: ToolRef[]) {
  const t = now();
  const gone = db().prepare("DELETE FROM tool_snapshots WHERE connection_id = ? AND endpoint = ? AND tool_name = ? AND fingerprint = 'missing'");
  for (const r of refs) gone.run(connectionId, r.endpoint, r.tool);
  const stmt = db().prepare("UPDATE tool_snapshots SET approved_fingerprint = fingerprint, approved_at = ? WHERE connection_id = ? AND endpoint = ? AND tool_name = ? AND fingerprint != 'missing'");
  for (const r of refs) stmt.run(t, connectionId, r.endpoint, r.tool);
}

/** Tools (of those given) that changed or disappeared since they were approved, or were never approved. */
export function drifted(connectionId: string, refs: ToolRef[]): ToolRef[] {
  const rows = db().prepare("SELECT endpoint, tool_name, fingerprint, approved_fingerprint FROM tool_snapshots WHERE connection_id = ?").all(connectionId) as Row[];
  return refs.filter((r) => {
    const row = rows.find((x) => x.endpoint === r.endpoint && x.tool_name === r.tool);
    return !row || !row.approved_fingerprint || row.fingerprint !== row.approved_fingerprint;
  });
}

/** Which of these tools have an approved snapshot (optional tools a store may not have). */
export function approvedTools(connectionId: string): ToolRef[] {
  return (db().prepare("SELECT endpoint, tool_name FROM tool_snapshots WHERE connection_id = ? AND approved_fingerprint IS NOT NULL").all(connectionId) as Row[]).map((r) => ({
    endpoint: r.endpoint,
    tool: r.tool_name,
  }));
}
