import "server-only";
import { db, now } from "@/lib/db";
import { newId } from "@/lib/ids";
import { encrypt } from "@/lib/secrets";
import type { ToolMeta } from "./types";

/**
 * Append-only audit of tool calls (DPDP). Input and output are encrypted together and capped;
 * keys that look like credentials are dropped before anything is stored.
 */

export type AuditPhase = "execute" | "propose" | "commit" | "release";
export type AuditStatus = "ok" | "error" | "denied" | "timeout" | "proposed" | "rate_limited" | "unavailable";

const SECRET_KEY = /token|secret|authorization|password|api[_-]?key/i;
const MAX_PAYLOAD = 16_000;

function redact(v: unknown, depth = 0): unknown {
  if (depth > 6) return "[…]";
  if (Array.isArray(v)) return v.slice(0, 50).map((x) => redact(x, depth + 1));
  if (v && typeof v === "object")
    return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, SECRET_KEY.test(k) ? "[redacted]" : redact(x, depth + 1)]));
  return v;
}

export function audit(e: {
  assistantId: string;
  conversationId: string | null;
  turnId: string;
  modelCallId?: string | null;
  meta: Pick<ToolMeta, "key" | "provider" | "kind">;
  phase: AuditPhase;
  status: AuditStatus;
  denyReason?: string | null;
  latencyMs?: number | null;
  actor?: "customer" | "owner" | "system";
  idempotencyKey?: string | null;
  input?: unknown;
  output?: unknown;
}): string {
  const id = newId("tcl");
  let payload: string | null = null;
  if (e.input !== undefined || e.output !== undefined) {
    let json = JSON.stringify(redact({ input: e.input, output: e.output }));
    if (json.length > MAX_PAYLOAD) json = JSON.stringify({ truncated: true, head: json.slice(0, MAX_PAYLOAD) });
    payload = encrypt(json);
  }
  db()
    .prepare(
      `INSERT INTO tool_calls (id, assistant_id, conversation_id, turn_id, model_call_id, tool_key, provider, kind, phase, status,
         deny_reason, latency_ms, actor, idempotency_key, payload_enc, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      id,
      e.assistantId,
      e.conversationId,
      e.turnId,
      e.modelCallId ?? null,
      e.meta.key,
      e.meta.provider,
      e.meta.kind,
      e.phase,
      e.status,
      e.denyReason ?? null,
      e.latencyMs ?? null,
      e.actor || "customer",
      e.idempotencyKey ?? null,
      payload,
      now(),
    );
  return id;
}

/** Calls of one tool in a conversation (proposals and runs), for per-conversation limits. */
/**
 * Calls so far in a conversation. Per tool, only calls that did something (ok or proposed) count, so a
 * few invalid tries (e.g. no phone number yet) don't use up a tool. The overall count includes every
 * call, which still stops a model stuck in a loop.
 */
export function callsInConversation(conversationId: string, toolKey?: string): number {
  const sql = toolKey
    ? "SELECT COUNT(*) n FROM tool_calls WHERE conversation_id = ? AND tool_key = ? AND phase IN ('execute','propose') AND status IN ('ok','proposed')"
    : "SELECT COUNT(*) n FROM tool_calls WHERE conversation_id = ? AND phase IN ('execute','propose')";
  const args = toolKey ? [conversationId, toolKey] : [conversationId];
  return (db().prepare(sql).get(...args) as { n: number }).n;
}
