import "server-only";
import type { Assistant, Conversation } from "@/lib/db";
import { DEFAULT_CONSENT } from "@/lib/playbook";
import { maskPhone } from "./confirm-card";
import type { Resolution } from "./confirm";
import type { Channel } from "./types";

/**
 * Per-turn details for the agent: the date, channel, identity, privacy notice and the state of any
 * proposal. They go into the latest user message (after the cached prefix), never the system prompt,
 * so the cached tools + instructions stay the same between turns.
 */
export function turnContext(o: {
  assistant: Assistant;
  conversation: Conversation;
  channel: Channel;
  now: number;
  resolution: Resolution;
  /** Capabilities that are down this turn, with what to do instead. */
  notes?: string[];
}): string {
  const tz = o.assistant.timezone || "Asia/Kolkata";
  let date: string;
  try {
    date = new Intl.DateTimeFormat("en-IN", { dateStyle: "full", timeStyle: "short", timeZone: tz }).format(new Date(o.now));
  } catch {
    date = new Date(o.now).toISOString();
  }
  const lines = [`Now: ${date} (${tz})`, `Channel: ${o.channel === "whatsapp" ? "WhatsApp" : o.channel === "widget" ? "website chat" : "dashboard test chat"}`];
  const phone = o.conversation.verified_phone;
  lines.push(phone ? `Customer phone (verified): ${maskPhone(phone)}. Masked here for privacy; the business and the tools have the full number. Don't ask for it again.` : "Customer phone: not known.");
  if (!o.conversation.consent_at)
    lines.push(`Privacy notice: before asking for personal details the first time, tell the customer in one short sentence: "${(o.assistant.consent_text || DEFAULT_CONSENT).replace(/"/g, "'")}"`);

  const r = o.resolution;
  if (r.kind === "committed")
    lines.push(`The customer just confirmed "${r.card.title}" and it is done. Result: ${JSON.stringify(r.outcome.data).slice(0, 1500)}. Tell them it's done, with any reference from the result.`);
  else if (r.kind === "failed") lines.push(`The customer confirmed "${r.card.title}" but it failed: ${r.message}. Apologise and offer a callback or the team.`);
  else if (r.kind === "declined") lines.push(`The customer declined "${r.card.title}", so nothing was done. Ask what they'd like to change.`);
  else if (r.kind === "expired") lines.push(`The earlier proposal "${r.card.title}" expired before it was confirmed, so nothing was done. Check again before proposing it.`);
  else if (r.kind === "in_progress")
    lines.push(`The customer confirmed "${r.card.title}" and it is still being processed. Tell them it's in progress and that they'll get the confirmation shortly; don't say it's done or failed.`);
  else if (r.kind === "open")
    lines.push(`"${r.card.title}" is waiting for the customer's confirmation. If they changed a detail, propose it again with the change; otherwise remind them to confirm.`);
  for (const n of o.notes || []) lines.push(n);
  return `<turn_context>\n${lines.join("\n")}\n</turn_context>`;
}
