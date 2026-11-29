import "server-only";
import { db, currentMonth, now, type User } from "./db";
import { planFor } from "./plans";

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
