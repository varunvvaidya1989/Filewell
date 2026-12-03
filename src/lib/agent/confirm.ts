import "server-only";
import { db, now, type Assistant, type Conversation } from "@/lib/db";
import { newId } from "@/lib/ids";
import { audit } from "./audit";
import { buildCard } from "./confirm-card";
import type { ConfirmCard, Prepared, ToolContext, ToolMeta, ToolOutcome, ToolProvider, TurnState } from "./types";

/**
 * Confirm-before-write, as propose then commit (docs/design/agentic-assistant.md §3.2):
 *  - In the turn, a write that needs confirmation stores its exact validated input and a card, and the loop stops.
 *  - On the customer's next message (a button, or "yes"/"haan"), the stored input runs in code. No model is in
 *    that path, and the pending → committing update has a single winner, so a double tap commits once.
 */

export const CONFIRM_TTL_MS = 15 * 60 * 1000;

export type PendingStatus = "pending" | "committing" | "committed" | "declined" | "expired" | "superseded" | "failed";

export type PendingRow = {
  id: string;
  assistant_id: string;
  conversation_id: string;
  tool_key: string;
  tool_call_id: string;
  input_json: string;
  card_json: string;
  prepared_json: string | null;
  status: PendingStatus;
  expires_at: number;
  decided_at: number | null;
  decided_via: string | null;
  result_json: string | null;
  created_at: number;
};

export function livePending(conversationId: string): PendingRow | null {
  return (
    (db().prepare("SELECT * FROM pending_confirmations WHERE conversation_id = ? AND status = 'pending'").get(conversationId) as PendingRow | undefined) || null
  );
}

/** A confirmed write of this conversation that is still running (one live card per conversation). */
export function committingPending(conversationId: string): boolean {
  return !!db().prepare("SELECT 1 FROM pending_confirmations WHERE conversation_id = ? AND status = 'committing'").get(conversationId);
}

export function getPending(id: string, conversationId: string): PendingRow | null {
  return (db().prepare("SELECT * FROM pending_confirmations WHERE id = ? AND conversation_id = ?").get(id, conversationId) as PendingRow | undefined) || null;
}

const parse = <T>(s: string | null): T | undefined => {
  if (!s) return undefined;
  try {
    return JSON.parse(s) as T;
  } catch {
    return undefined;
  }
};

type ToolLookup = (key: string) => { meta: ToolMeta; provider: ToolProvider } | null;

async function release(row: PendingRow, lookup: ToolLookup, ctx: Omit<ToolContext, "signal">) {
  const tool = lookup(row.tool_key);
  if (!tool?.provider.release || !row.prepared_json) return;
  try {
    await tool.provider.release(tool.meta, parse(row.prepared_json), ctx);
    audit({ assistantId: row.assistant_id, conversationId: row.conversation_id, turnId: ctx.turnId, meta: tool.meta, phase: "release", status: "ok", actor: "system" });
  } catch (e) {
    console.error("[agent:release]", e);
  }
}

/** Ends a still-pending confirmation (declined, expired, superseded) and releases what it held. */
async function close(row: PendingRow, status: "declined" | "expired" | "superseded", via: string, lookup: ToolLookup, ctx: Omit<ToolContext, "signal">) {
  const changed = db()
    .prepare("UPDATE pending_confirmations SET status = ?, decided_at = ?, decided_via = ? WHERE id = ? AND status = 'pending'")
    .run(status, now(), via, row.id).changes;
  if (changed) await release(row, lookup, ctx);
}

/**
 * Stores a proposed write and returns its card. Any earlier live proposal in the conversation is
 * superseded (and what it held released, whichever tool made it). Returns null, after releasing what
 * this proposal held, when an earlier confirmed write is still running.
 */
export async function propose(o: {
  meta: ToolMeta;
  provider: ToolProvider;
  input: Record<string, unknown>;
  prepared: Prepared;
  ctx: ToolContext;
  turn: TurnState;
  modelCallId: string;
}): Promise<ConfirmCard | null> {
  const { meta, provider, ctx } = o;
  const busy = async () => {
    if (provider.release && o.prepared.state !== undefined) await provider.release(meta, o.prepared.state, ctx).catch((e) => console.error("[agent:release]", e));
    return null;
  };
  if (committingPending(ctx.conversation.id)) return busy();
  const earlier = livePending(ctx.conversation.id);
  if (earlier) {
    // The earlier card may be another tool's (a held slot from book, then a cancel): look its tool up.
    const { findTool } = await import("./registry");
    await close(earlier, "superseded", "system", (k) => (k === meta.key ? { meta, provider } : findTool(ctx.assistant, ctx.channel, k)), ctx);
  }

  const id = newId("cfm");
  const expiresAt = o.prepared.expiresAt ?? ctx.now + CONFIRM_TTL_MS;
  const card = buildCard({ id, meta, input: o.input, prepared: o.prepared, locale: ctx.locale, timeZone: ctx.timezone, expiresAt });
  const toolCallId = audit({
    assistantId: ctx.assistant.id,
    conversationId: ctx.conversation.id,
    turnId: o.turn.turnId,
    modelCallId: o.modelCallId,
    meta,
    phase: "propose",
    status: "proposed",
    idempotencyKey: id,
    input: o.input,
    output: card,
  });
  // Only one live card per conversation (unique index): an earlier one may have started committing meanwhile.
  const inserted = db()
    .prepare(
      `INSERT OR IGNORE INTO pending_confirmations (id, assistant_id, conversation_id, tool_key, tool_call_id, input_json, card_json, prepared_json, status, expires_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`,
    )
    .run(id, ctx.assistant.id, ctx.conversation.id, meta.key, toolCallId, JSON.stringify(o.input), JSON.stringify(card), o.prepared.state === undefined ? null : JSON.stringify(o.prepared.state), expiresAt, now()).changes;
  if (!inserted) return busy();
  o.turn.proposed = card;
  return card;
}

/** Cancels a proposal made in a turn whose reply was then blocked by the output check. */
export async function withdraw(cardId: string, lookup: ToolLookup, ctx: Omit<ToolContext, "signal">) {
  const row = getPending(cardId, ctx.conversation.id);
  if (row) await close(row, "superseded", "system", lookup, ctx);
}

// ---------------------------------------------------------------------------
// Customer's answer
// ---------------------------------------------------------------------------

export type Decision = "yes" | "no" | "other";

// Short replies that are clearly a yes or a no, in English, Hinglish and Hindi. Anything else goes to the classifier.
const YES = /^\s*(yes|yeah|yep|y|ok|okay|okk?|sure|confirm(ed)?|go ahead|done|correct|right|haa?n?|haanji|ha ji|han ji|ji|ji haan|theek hai|thik hai|thik h|sahi hai|kar do|kardo|हाँ|हां|जी|जी हाँ|ठीक है|👍|✅)\s*[.!]*\s*$/i;
const NO = /^\s*(no|nope|n|nah|cancel|don'?t|stop|change|wrong|nahi|nahin|nai|mat karo|rehne do|नहीं|ना|❌)\s*[.!]*\s*$/i;

export function quickDecision(text: string): Decision | null {
  if (YES.test(text)) return "yes";
  if (NO.test(text)) return "no";
  return null;
}

export type Resolution =
  | { kind: "none" }
  | { kind: "committed"; card: ConfirmCard; outcome: Extract<ToolOutcome, { ok: true }> }
  | { kind: "failed"; card: ConfirmCard; message: string }
  | { kind: "declined"; card: ConfirmCard }
  | { kind: "expired"; card: ConfirmCard }
  /** The customer said something else; the proposal stays open. */
  | { kind: "open"; card: ConfirmCard }
  /** Confirmed and still running in another turn (a slow provider). */
  | { kind: "in_progress"; card: ConfirmCard };

/**
 * Applies the customer's answer to the conversation's live proposal, if there is one.
 * `button` is a structured decision (widget button, WhatsApp reply button); otherwise the text is
 * checked with quickDecision and then `classify` (a small model). `beforeCommit` runs right before a
 * commit (chat.ts waits for the input guardrail there when the decision came from free text).
 */
export async function resolvePending(o: {
  assistant: Assistant;
  conversation: Conversation;
  ctx: Omit<ToolContext, "signal" | "idempotencyKey">;
  lookup: ToolLookup;
  button?: { id: string; decision: "yes" | "no" } | null;
  text: string;
  classify?: (card: ConfirmCard, text: string) => Promise<Decision>;
  beforeCommit?: () => Promise<void>;
}): Promise<Resolution> {
  const row = o.button ? getPending(o.button.id, o.conversation.id) : livePending(o.conversation.id);
  if (!row) return { kind: "none" };
  const card = parse<ConfirmCard>(row.card_json)!;

  // Another turn is running this write right now (a double tap): wait for it and report its outcome.
  if (row.status === "committing") return settled(await waitForCommit(row.id, row.conversation_id), card);

  // A second tap on an already-decided card gets the same answer, without running anything again.
  if (row.status === "committed") return { kind: "committed", card, outcome: parse(row.result_json)! };
  if (row.status === "failed") return { kind: "failed", card, message: parse<{ message: string }>(row.result_json)?.message || "" };
  if (row.status !== "pending") return o.button ? { kind: "expired", card } : { kind: "none" };

  if (row.expires_at <= o.ctx.now) {
    await close(row, "expired", "system", o.lookup, o.ctx);
    return { kind: "expired", card };
  }

  let decision: Decision = o.button?.decision ?? quickDecision(o.text) ?? "other";
  if (!o.button && decision === "other" && o.classify) decision = await o.classify(card, o.text).catch(() => "other" as const);
  if (decision === "other") return { kind: "open", card };
  if (decision === "no") {
    await close(row, "declined", o.button ? "button" : "text", o.lookup, o.ctx);
    return { kind: "declined", card };
  }

  await o.beforeCommit?.();
  return commit(row, card, o.button ? "button" : "text", o.lookup, o.ctx);
}

/** Waits (up to the commit timeout) while another turn is committing this confirmation. */
async function waitForCommit(id: string, conversationId: string, maxMs = 35_000): Promise<PendingRow> {
  const until = Date.now() + maxMs;
  let row = getPending(id, conversationId)!;
  while (row.status === "committing" && Date.now() < until) {
    await new Promise((r) => setTimeout(r, 50));
    row = getPending(id, conversationId)!;
  }
  return row;
}

/** What a decided confirmation means for the customer's latest message. */
function settled(row: PendingRow, card: ConfirmCard): Resolution {
  if (row.status === "committed") return { kind: "committed", card, outcome: parse(row.result_json)! };
  if (row.status === "failed") return { kind: "failed", card, message: parse<{ message: string }>(row.result_json)?.message || "" };
  // Still committing after the wait (very slow provider): don't claim it failed or expired.
  if (row.status === "committing") return { kind: "in_progress", card };
  return { kind: "expired", card };
}

async function commit(row: PendingRow, card: ConfirmCard, via: string, lookup: ToolLookup, baseCtx: Omit<ToolContext, "signal" | "idempotencyKey">): Promise<Resolution> {
  const conn = db();
  const won = conn.prepare("UPDATE pending_confirmations SET status = 'committing', decided_at = ?, decided_via = ? WHERE id = ? AND status = 'pending'").run(now(), via, row.id).changes;
  if (!won) return settled(await waitForCommit(row.id, row.conversation_id), card);
  const tool = lookup(row.tool_key);
  const ctx: ToolContext = { ...baseCtx, idempotencyKey: row.id, signal: AbortSignal.timeout(30_000) };
  let outcome: ToolOutcome;
  const started = Date.now();
  if (!tool?.provider.commit) outcome = { ok: false, code: "unavailable", message: "This action is no longer available." };
  else {
    try {
      // The commit is not tied to the customer's request: closing the widget can't leave it half done.
      outcome = await tool.provider.commit(tool.meta, parse<Record<string, unknown>>(row.input_json) || {}, parse(row.prepared_json), ctx);
    } catch (e) {
      console.error(`[agent:commit:${row.tool_key}]`, e);
      outcome = { ok: false, code: "upstream", message: "Something went wrong while doing this." };
    }
  }
  const status = outcome.ok ? "committed" : "failed";
  conn.prepare("UPDATE pending_confirmations SET status = ?, result_json = ? WHERE id = ?").run(status, JSON.stringify(outcome), row.id);
  if (tool)
    audit({
      assistantId: row.assistant_id,
      conversationId: row.conversation_id,
      turnId: baseCtx.turnId,
      meta: tool.meta,
      phase: "commit",
      status: outcome.ok ? "ok" : "error",
      denyReason: outcome.ok ? null : outcome.code,
      latencyMs: Date.now() - started,
      idempotencyKey: row.id,
      output: outcome,
    });
  return outcome.ok ? { kind: "committed", card, outcome } : { kind: "failed", card, message: outcome.message };
}
