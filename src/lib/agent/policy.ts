import "server-only";
import { dynamicTool } from "ai";
import { db } from "@/lib/db";
import { audit, callsInConversation } from "./audit";
import { propose } from "./confirm";
import { TurnBlocked, type IdentityVia, type ToolContext, type ToolEventStatus, type ToolFailure, type ToolMeta, type ToolOutcome, type ToolProvider, type TurnState } from "./types";

/**
 * The only way a tool runs. Every safety rule lives here, so providers stay simple:
 *  1. wait for the input guardrail (a blocked message never runs a tool);
 *  2. validate the input against the tool's schema;
 *  3. per-conversation call limits;
 *  4. identity check, then identity-bound fields are filled from the verified identity;
 *  5. writes that need confirmation are proposed (stored with a card), not run;
 *  6. everything else runs with a timeout, and its result is cleaned and capped as untrusted data;
 *  7. every call is audited.
 */

/** Most tool calls (all tools together) in one conversation. */
export const MAX_CALLS_PER_CONVERSATION = 40;
const MAX_STRING = 2_000;

// Control and invisible formatting characters (zero-width, bidi overrides) that can hide instructions.
const INVISIBLE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F​-‏‪-‮⁠-⁤⁦-⁯﻿]/g;

/** Strips invisible characters and caps every string; results are data for the model, never instructions. */
export function sanitize(v: unknown, depth = 0): unknown {
  if (depth > 8) return null;
  if (typeof v === "string") {
    const s = v.replace(INVISIBLE, "");
    return s.length > MAX_STRING ? `${s.slice(0, MAX_STRING)}…` : s;
  }
  if (Array.isArray(v)) return v.slice(0, 100).map((x) => sanitize(x, depth + 1));
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, sanitize(x, depth + 1)]));
  return v;
}

/** Fits a result into maxChars of JSON by trimming the longest arrays first. */
export function capResult(data: unknown, maxChars: number): unknown {
  let d = data;
  for (let i = 0; i < 20 && JSON.stringify(d ?? null).length > maxChars; i++) {
    if (Array.isArray(d) && d.length > 1) d = d.slice(0, Math.ceil(d.length / 2));
    else if (d && typeof d === "object") {
      const entries = Object.entries(d as Record<string, unknown>);
      const arr = entries.filter(([, x]) => Array.isArray(x) && x.length > 1).sort((a, b) => JSON.stringify(b[1]).length - JSON.stringify(a[1]).length)[0];
      if (!arr) break;
      d = { ...(d as object), [arr[0]]: (arr[1] as unknown[]).slice(0, Math.ceil((arr[1] as unknown[]).length / 2)), truncated: true };
    } else break;
  }
  const json = JSON.stringify(d ?? null);
  return json.length > maxChars ? { truncated: true, text: json.slice(0, maxChars) } : d;
}

function withTimeout<T>(p: Promise<T>, ms: number, signal: AbortSignal): Promise<T | "timeout"> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => resolve("timeout"), ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal.reason ?? new Error("aborted"));
    };
    signal.addEventListener("abort", onAbort, { once: true });
    p.then(
      (v) => {
        clearTimeout(timer);
        signal.removeEventListener("abort", onAbort);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        signal.removeEventListener("abort", onAbort);
        reject(e);
      },
    );
  });
}

function verifiedIdentity(conversationId: string): ToolContext["identity"] {
  const row = db().prepare("SELECT verified_phone, verified_via FROM conversations WHERE id = ?").get(conversationId) as
    | { verified_phone: string | null; verified_via: string | null }
    | undefined;
  return row?.verified_phone ? { phone: row.verified_phone, via: (row.verified_via || "whatsapp") as IdentityVia } : null;
}

/** Input shape the model sees: identity-bound fields are removed. */
export function modelSchema(meta: ToolMeta) {
  const bound = meta.identityBindings?.map((b) => b.field) || [];
  if (!bound.length) return meta.input;
  return meta.input.omit(Object.fromEntries(bound.map((f) => [f, true])) as never);
}

export type ModelToolResult =
  | { status: "ok"; result: unknown }
  | { status: "error"; code: ToolFailure["code"]; message: string }
  | { status: "needs_confirmation"; confirmation_id: string; summary: string };

/** Runs one tool call through every policy step. Exported for tests; the model reaches it through wrapTool. */
export async function runTool(
  meta: ToolMeta,
  provider: ToolProvider,
  rawInput: unknown,
  ctx: ToolContext,
  gate: Promise<void>,
  turn: TurnState,
  modelCallId: string,
): Promise<ModelToolResult> {
  // 1. Nothing runs before the input guardrail has allowed the message.
  try {
    await gate;
  } catch {
    throw new TurnBlocked();
  }

  const base = { assistantId: ctx.assistant.id, conversationId: ctx.conversation.id, turnId: turn.turnId, modelCallId, meta };
  const playground = ctx.channel === "app";
  turn.emit({ type: "tool_call", id: modelCallId, tool: meta.name, title: meta.title, kind: meta.kind, input: playground ? rawInput : undefined });

  const finish = (status: ToolEventStatus, summary?: string, output?: unknown) => {
    turn.activity.push({ id: modelCallId, tool: meta.name, title: meta.title, status, summary });
    turn.emit({ type: "tool_result", id: modelCallId, tool: meta.name, status, summary, output: playground ? output : undefined });
  };
  const fail = (f: ToolFailure, status: ToolEventStatus, auditStatus: Parameters<typeof audit>[0]["status"], input?: unknown): ModelToolResult => {
    audit({ ...base, phase: "execute", status: auditStatus, denyReason: f.code, input, output: f });
    finish(status, f.message);
    return { status: "error", code: f.code, message: f.message };
  };

  // 2. Schema. Identity-bound fields are filled after validation of the model's part.
  const parsed = modelSchema(meta).safeParse(rawInput ?? {});
  if (!parsed.success) {
    const message = parsed.error.issues.map((i) => `${i.path.join(".") || "input"}: ${i.message}`).join("; ").slice(0, 300);
    return fail({ ok: false, code: "invalid_input", message }, "error", "error", rawInput);
  }
  const input: Record<string, unknown> = { ...(parsed.data as Record<string, unknown>) };

  // 3. Limits.
  if (callsInConversation(ctx.conversation.id, meta.key) >= meta.maxCallsPerConversation || callsInConversation(ctx.conversation.id) >= MAX_CALLS_PER_CONVERSATION)
    return fail({ ok: false, code: "rate_limited", message: "This action has been used too many times in this conversation. Offer to connect the customer with the team." }, "rate_limited", "rate_limited", input);

  // 4. Identity. A tool earlier in this turn may have verified the customer (verify_booking), so look again.
  if (!ctx.identity) ctx = { ...ctx, identity: verifiedIdentity(ctx.conversation.id) };
  if (meta.needsIdentity === "customer" && !ctx.identity) {
    turn.emit({ type: "identity_request", method: meta.provider === "sheets" ? "record_ref" : "booking_ref", reason: meta.title });
    return fail({ ok: false, code: "identity_required", message: "The customer's identity must be verified first. Ask them to verify before trying again." }, "denied", "denied", input);
  }
  for (const b of meta.identityBindings || []) if (ctx.identity) input[b.field] = ctx.identity.phone;

  // 5. Writes that need the customer's confirmation are proposed, not run.
  if (meta.confirm) {
    if (!provider.prepare) return fail({ ok: false, code: "unavailable", message: "This action isn't available." }, "unavailable", "unavailable", input);
    const prepared = await provider.prepare(meta, input, ctx);
    if ("ok" in prepared && prepared.ok === false) return fail(prepared, "error", "error", input);
    const card = await propose({ meta, provider, input, prepared: prepared as Exclude<typeof prepared, ToolFailure>, ctx, turn, modelCallId });
    if (!card)
      return fail({ ok: false, code: "conflict", message: "The customer's previous request is still being completed. Ask them to wait a moment, then try again." }, "error", "error", input);
    // The card's details back up a reply that repeats them ("I've held 5 pm with Priya, please confirm").
    const details = [card.title, ...card.fields.map((f) => `${f.label}: ${f.value}`), card.note].filter(Boolean).join("; ");
    turn.evidence.push(`[tool:${meta.name}] Waiting for the customer to confirm: ${String(sanitize(details))}`);
    turn.onEvidence?.();
    finish("needs_confirmation", card.title);
    return { status: "needs_confirmation", confirmation_id: card.id, summary: card.title };
  }

  // 6. Run with a timeout.
  const started = Date.now();
  let outcome: ToolOutcome | "timeout";
  try {
    outcome = await withTimeout(provider.execute(meta, input, ctx), meta.timeoutMs, ctx.signal);
  } catch (e) {
    if (ctx.signal.aborted) throw e;
    console.error(`[agent:${meta.key}]`, e);
    outcome = { ok: false, code: "upstream", message: "The tool failed. Apologise and offer a callback or the team." };
  }
  const latencyMs = Date.now() - started;
  if (outcome === "timeout") {
    audit({ ...base, phase: "execute", status: "timeout", latencyMs, input });
    finish("timeout", "Timed out");
    return { status: "error", code: "timeout", message: "The tool took too long. Apologise and offer a callback or the team." };
  }
  if (!outcome.ok) {
    audit({ ...base, phase: "execute", status: "error", denyReason: outcome.code, latencyMs, input, output: outcome });
    finish("error", outcome.message);
    return { status: "error", code: outcome.code, message: outcome.message };
  }
  const result = capResult(sanitize(outcome.data), meta.maxResultChars);
  audit({ ...base, phase: "execute", status: "ok", latencyMs, input, output: result });
  if (outcome.text) {
    turn.evidence.push(`[tool:${meta.name}] ${String(sanitize(outcome.text))}`);
    turn.onEvidence?.();
  }
  if (outcome.customerText) (turn.customerEvidence ??= []).push(`[tool:${meta.name}] ${String(sanitize(outcome.customerText))}`);
  if (meta.endsTurn) {
    turn.ended = true;
    if (meta.key === "builtin.request_human" && ctx.channel === "whatsapp") turn.handoff = true;
  }
  finish("ok", undefined, result);
  return { status: "ok", result };
}

export function wrapTool(meta: ToolMeta, provider: ToolProvider, ctx: ToolContext, gate: Promise<void>, turn: TurnState) {
  return dynamicTool({
    description: meta.description,
    inputSchema: modelSchema(meta),
    execute: (input, opts) => runTool(meta, provider, input, { ...ctx, signal: opts.abortSignal ?? ctx.signal }, gate, turn, opts.toolCallId),
  });
}
