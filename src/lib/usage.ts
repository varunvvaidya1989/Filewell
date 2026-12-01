import "server-only";
import { db, currentMonth, now, type User } from "./db";
import { MODEL_PRICES, planFor, usdToInr } from "./plans";
import { newId } from "./ids";

export type UsageSummary = {
  month: string;
  messages: number;
  messageLimit: number;
  assistants: number;
  assistantLimit: number;
  documents: number;
  documentLimit: number;
  inputTokens: number;
  outputTokens: number;
};

export function usageFor(user: Pick<User, "id" | "plan">): UsageSummary {
  const plan = planFor(user.plan);
  const month = currentMonth();
  const u = db()
    .prepare(
      "SELECT COUNT(*) AS n, COALESCE(SUM(input_tokens),0) AS i, COALESCE(SUM(output_tokens),0) AS o FROM usage_events WHERE user_id = ? AND month = ? AND kind = 'message'",
    )
    .get(user.id, month) as { n: number; i: number; o: number };
  const a = db().prepare("SELECT COUNT(*) AS n FROM assistants WHERE user_id = ?").get(user.id) as { n: number };
  const d = db()
    .prepare("SELECT COUNT(*) AS n FROM documents d JOIN assistants a ON a.id = d.assistant_id WHERE a.user_id = ?")
    .get(user.id) as { n: number };
  return {
    month,
    messages: u.n,
    messageLimit: plan.messagesPerMonth,
    assistants: a.n,
    assistantLimit: plan.assistants,
    documents: d.n,
    documentLimit: plan.documents,
    inputTokens: u.i,
    outputTokens: u.o,
  };
}

export function recordMessageUsage(userId: string, inputTokens: number, outputTokens: number) {
  db()
    .prepare("INSERT INTO usage_events (user_id, month, kind, input_tokens, output_tokens, created_at) VALUES (?, ?, 'message', ?, ?, ?)")
    .run(userId, currentMonth(), inputTokens, outputTokens, now());
}

export type ModelCallUsage = {
  model: string;
  inputTokens?: number;
  outputTokens?: number;
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
  reasoningTokens?: number;
};

/** Cost of one model call in millionths of a dollar. Input tokens include cached ones, which are priced separately. */
export function costMicros(u: ModelCallUsage): number {
  const p = MODEL_PRICES[u.model];
  if (!p) return 0;
  const read = u.cacheReadTokens || 0;
  const write = u.cacheWriteTokens || 0;
  const plain = Math.max(0, (u.inputTokens || 0) - read - write);
  return Math.round(plain * p.input + read * p.cacheRead + write * p.cacheWrite + (u.outputTokens || 0) * p.output);
}

/**
 * One row per model call (RAG answer, agent step), kind 'model_call'. These don't count as
 * messages; they feed the cost view and the fair-use ceiling.
 */
export function recordModelCall(userId: string, ctx: { assistantId: string; conversationId: string }, u: ModelCallUsage) {
  db()
    .prepare(
      `INSERT INTO usage_events (user_id, month, kind, input_tokens, output_tokens, assistant_id, conversation_id, model,
         cache_read_tokens, cache_write_tokens, reasoning_tokens, cost_micros, created_at)
       VALUES (?, ?, 'model_call', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      userId,
      currentMonth(),
      u.inputTokens || 0,
      u.outputTokens || 0,
      ctx.assistantId,
      ctx.conversationId,
      u.model,
      u.cacheReadTokens || 0,
      u.cacheWriteTokens || 0,
      u.reasoningTokens || 0,
      costMicros(u),
      now(),
    );
}

/** Model cost this month for an account, in rupees. */
export function modelCostInr(userId: string): number {
  const r = db()
    .prepare("SELECT COALESCE(SUM(cost_micros),0) AS c FROM usage_events WHERE user_id = ? AND month = ? AND kind = 'model_call'")
    .get(userId, currentMonth()) as { c: number };
  return (r.c / 1e6) * usdToInr();
}

/**
 * Whether agentic turns may run for this owner: the plan allows them and the monthly fair-use
 * ceiling isn't used up. At 80% an alert is raised for the owner (once per month).
 */
export function agentAllowed(user: Pick<User, "id" | "plan">): boolean {
  const plan = planFor(user.plan);
  if (!plan.agentic) return false;
  const used = modelCostInr(user.id);
  if (used >= plan.modelCostCeilingInr * 0.8) {
    const month = currentMonth();
    const full = used >= plan.modelCostCeilingInr;
    db()
      .prepare("INSERT OR IGNORE INTO owner_alerts (id, user_id, kind, message, dedupe_key, created_at) VALUES (?, ?, 'cost_ceiling', ?, ?, ?)")
      .run(
        newId("alr"),
        user.id,
        full
          ? `Your assistants used this month's AI allowance, so they answer from the knowledge base only (no tools) until ${month} ends.`
          : "Your assistants have used 80% of this month's AI allowance. At 100% they answer from the knowledge base only until the month ends.",
        `cost:${user.id}:${month}:${full ? 100 : 80}`,
        now(),
      );
    if (full) return false;
  }
  return true;
}

export class LimitError extends Error {
  name = "LimitError";
  status = 402;
}

export function assertCanSendMessage(user: Pick<User, "id" | "plan">) {
  const u = usageFor(user);
  if (u.messages >= u.messageLimit)
    throw new LimitError(`Monthly message limit reached (${u.messageLimit}). Upgrade your plan to keep chatting.`);
}

export function assertCanCreateAssistant(user: Pick<User, "id" | "plan">) {
  const u = usageFor(user);
  if (u.assistants >= u.assistantLimit)
    throw new LimitError(`Your plan allows ${u.assistantLimit} assistant(s). Upgrade to add more.`);
}

export function assertCanAddDocument(user: Pick<User, "id" | "plan">) {
  const u = usageFor(user);
  if (u.documents >= u.documentLimit)
    throw new LimitError(`Your plan allows ${u.documentLimit} knowledge-base sources. Upgrade to add more.`);
}
