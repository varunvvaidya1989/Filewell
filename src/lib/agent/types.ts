/**
 * Types shared by the agent loop, the tool registry, the policy layer and tool providers.
 * Design: docs/design/agentic-assistant.md §4.
 */
import type { z } from "zod";
import type { Assistant, Conversation } from "@/lib/db";
import type { Locale } from "@/lib/i18n/widget";

export type ProviderId = "builtin" | "scheduler" | "sheets" | "mcp";
export type ToolKind = "read" | "write";
/** low: only touches Filewell's own inbox (lead, hand-off). high: changes an outside record or contacts someone. */
export type ToolRisk = "low" | "high";
export type IdentityNeed = "none" | "customer";
export type Channel = "app" | "widget" | "whatsapp";

export interface ToolMeta {
  /** Stable key, e.g. 'builtin.capture_lead'. */
  key: string;
  /** Name the model sees: ^[a-zA-Z0-9_]{1,64}$, unique within a turn. */
  name: string;
  provider: ProviderId;
  /** Customer-facing label ("Saving your details"). */
  title: string;
  description: string;
  /** Full input schema, including identity-bound fields (removed from what the model sees). */
  input: z.ZodObject;
  kind: ToolKind;
  risk: ToolRisk;
  /** The customer must confirm a summary before the tool runs. Always true for write + high. */
  confirm: boolean;
  needsIdentity: IdentityNeed;
  /** Input fields filled from the verified identity by the policy layer, never by the model. */
  identityBindings?: { field: string; from: "phone" }[];
  timeoutMs: number;
  /** Cap on the JSON returned to the model. */
  maxResultChars: number;
  maxCallsPerConversation: number;
  /** Channels the tool is offered on (default: all). */
  channels?: Channel[];
  /** Calling this tool ends the turn (e.g. hand-off to a person). */
  endsTurn?: boolean;
}

export type IdentityVia = "whatsapp" | "otp" | "booking_ref" | "record_ref";

export interface VerifiedIdentity {
  phone: string;
  via: IdentityVia;
}

export interface ToolContext {
  assistant: Assistant;
  conversation: Conversation;
  channel: Channel;
  identity: VerifiedIdentity | null;
  locale: Locale;
  timezone: string;
  now: number;
  signal: AbortSignal;
  turnId: string;
  /** Set when a confirmed write runs: the confirmation id. */
  idempotencyKey?: string;
  /** Dashboard playground: providers must not change outside records unless the owner opted in. */
  playground: boolean;
}

export type ToolErrorCode =
  | "invalid_input"
  | "not_found"
  | "conflict"
  | "outside_rules"
  | "identity_required"
  | "rate_limited"
  | "unavailable"
  | "timeout"
  | "upstream"
  | "denied";

export type ToolFailure = { ok: false; code: ToolErrorCode; message: string; retryable?: boolean };
/**
 * `text` is a short plain rendering used by the output check and the leak detector's allowed text.
 * `customerText` is text a customer could have written (Sheets columns the assistant may change): it
 * backs up the reply for the output check, but never widens what the leak detector allows (§6.3).
 */
export type ToolSuccess = { ok: true; data: unknown; text: string; customerText?: string };
export type ToolOutcome = ToolSuccess | ToolFailure;

export interface ConfirmCard {
  id: string;
  title: string;
  fields: { label: string; value: string }[];
  note?: string;
  expiresAt: number;
  actions: [{ id: "yes"; label: string }, { id: "no"; label: string }];
}

export interface Prepared {
  /** Provider-written card parts (title, note, or nicer field values); the rest comes from the schema. */
  card?: Partial<Pick<ConfirmCard, "title" | "note" | "fields">>;
  /** Kept with the pending confirmation and handed to commit/release (e.g. a held slot id). */
  state?: unknown;
  /** How long the proposal stays valid (default 15 minutes). */
  expiresAt?: number;
}

export interface ToolProvider {
  id: ProviderId;
  /** Tools for this assistant on this channel. Must not call the network. */
  listTools(a: { assistant: Assistant; channel: Channel }): ToolMeta[];
  /** Short notes for the turn context when a capability is down (e.g. "booking is unavailable: offer a callback"). */
  notes?(a: { assistant: Assistant; channel: Channel }): string[];
  /** Reads, and low-risk writes that need no confirmation. */
  execute(meta: ToolMeta, input: Record<string, unknown>, ctx: ToolContext): Promise<ToolOutcome>;
  /** Confirmed writes, step 1: check rules and reserve, without changing outside records. */
  prepare?(meta: ToolMeta, input: Record<string, unknown>, ctx: ToolContext): Promise<Prepared | ToolFailure>;
  /** Confirmed writes, step 2: run the stored input. Must be idempotent on ctx.idempotencyKey. */
  commit?(meta: ToolMeta, input: Record<string, unknown>, prepared: unknown, ctx: ToolContext): Promise<ToolOutcome>;
  /** Undo prepare (declined, expired or superseded). */
  release?(meta: ToolMeta, prepared: unknown, ctx: Omit<ToolContext, "signal">): Promise<void>;
}

/** Compact record of one tool call, stored on the assistant message and shown in the inbox. */
export type ToolActivity = {
  id: string;
  tool: string;
  title: string;
  status: ToolEventStatus;
  summary?: string;
};

export type ToolEventStatus = "ok" | "error" | "denied" | "timeout" | "needs_confirmation" | "unavailable" | "rate_limited";

/** Events the policy layer reports to the chat stream while a turn runs. */
export type AgentEvent =
  | { type: "tool_call"; id: string; tool: string; title: string; kind: ToolKind; input?: unknown }
  | { type: "tool_result"; id: string; tool: string; status: ToolEventStatus; summary?: string; output?: unknown }
  | { type: "identity_request"; method: "otp" | "booking_ref" | "record_ref"; reason: string };

/** Mutable state of one agentic turn, shared by the loop, the policy layer and chat.ts. */
export interface TurnState {
  turnId: string;
  /** Text of tool results this turn: allowed text for the leak detector, evidence for the output check. */
  evidence: string[];
  /** Customer-writable tool text: evidence for the output check only (never allowed text for the leak detector). */
  customerEvidence?: string[];
  activity: ToolActivity[];
  /** A write proposed this turn and waiting for the customer. */
  proposed: ConfirmCard | null;
  /** A tool that ends the turn was called (hand-off). */
  ended: boolean;
  /** The customer was handed to a person on WhatsApp. */
  handoff: boolean;
  emit: (e: AgentEvent) => void;
  /** Called when evidence grows (the leak detector rebuilds its allowed text). */
  onEvidence?: () => void;
}

/** Thrown inside tools when the input guardrail blocked the customer's message. */
export class TurnBlocked extends Error {
  name = "TurnBlocked";
}
