import "server-only";
import { db, now, type Assistant, type Conversation, type Message, type User } from "./db";
import { newId } from "./ids";
import { retrieve, formatContext, type Source } from "./rag";
import { llmConfigured, streamChat, type ChatTurn } from "./llm";
import { assertCanSendMessage, recordMessageUsage } from "./usage";
import { characterPrompt } from "./character";

export type StreamEvent =
  | { type: "meta"; conversationId: string; sources: Pick<Source, "documentId" | "title" | "content">[]; demo: boolean }
  | { type: "text"; text: string }
  | { type: "done"; messageId: string }
  | { type: "error"; error: string };

const HISTORY_LIMIT = 20;

export function getOrCreateConversation(opts: {
  assistant: Assistant;
  conversationId?: string | null;
  source: "app" | "widget";
  userId?: string | null;
  visitorId?: string | null;
}): Conversation {
  const conn = db();
  if (opts.conversationId) {
    const c = conn.prepare("SELECT * FROM conversations WHERE id = ? AND assistant_id = ?").get(opts.conversationId, opts.assistant.id) as
      | Conversation
      | undefined;
    if (c && (opts.source === "app" ? c.source === "app" : c.visitor_id === opts.visitorId)) return c;
  }
  const id = newId("cnv");
  const t = now();
  conn
    .prepare(
      "INSERT INTO conversations (id, assistant_id, user_id, source, visitor_id, title, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'New conversation', ?, ?)",
    )
    .run(id, opts.assistant.id, opts.userId || null, opts.source, opts.visitorId || null, t, t);
  return conn.prepare("SELECT * FROM conversations WHERE id = ?").get(id) as Conversation;
}

function demoAnswer(question: string, sources: Source[], name: string): string {
  const hi = `Hi, I'm ${name}! `;
  if (!sources.length)
    return `${hi}**Demo mode** — no \`AI_GATEWAY_API_KEY\` is configured, so this is a placeholder reply.\n\nYou asked: _"${question}"_\n\nI couldn't find anything relevant in this assistant's knowledge base. Add documents or URLs on the **Knowledge** tab, then set \`AI_GATEWAY_API_KEY\` in \`.env\` to get real AI answers.`;
  const bullets = sources
    .slice(0, 3)
    .map((s, i) => `- [${i + 1}] **${s.title}** — ${s.content.replace(/\s+/g, " ").slice(0, 220)}…`)
    .join("\n");
  return `${hi}**Demo mode** — no \`AI_GATEWAY_API_KEY\` is configured, so here are the most relevant passages retrieved from the knowledge base for _"${question}"_:\n\n${bullets}\n\nSet \`AI_GATEWAY_API_KEY\` in \`.env\` and the AI will turn these into a real, cited answer.`;
}

/** Runs one chat turn and returns an NDJSON stream of StreamEvents. */
export function runChatTurn(opts: {
  assistant: Assistant;
  owner: User;
  conversation: Conversation;
  userText: string;
}): ReadableStream<Uint8Array> {
  const { assistant, owner, conversation, userText } = opts;
  const enc = new TextEncoder();
  const abort = new AbortController();

  return new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (e: StreamEvent) => controller.enqueue(enc.encode(JSON.stringify(e) + "\n"));
      const conn = db();
      try {
        assertCanSendMessage(owner);

        const history = (
          conn
            .prepare("SELECT role, content FROM messages WHERE conversation_id = ? ORDER BY created_at DESC LIMIT ?")
            .all(conversation.id, HISTORY_LIMIT) as Pick<Message, "role" | "content">[]
        ).reverse();
        // History must start with a user turn.
        while (history.length && history[0].role !== "user") history.shift();

        const sources = await retrieve(assistant.id, userText);
        const t = now();
        conn
          .prepare("INSERT INTO messages (id, conversation_id, role, content, created_at) VALUES (?, ?, 'user', ?, ?)")
          .run(newId("msg"), conversation.id, userText, t);
        if (conversation.title === "New conversation")
          conn.prepare("UPDATE conversations SET title = ? WHERE id = ?").run(userText.slice(0, 60), conversation.id);

        const demo = !llmConfigured();
        send({
          type: "meta",
          conversationId: conversation.id,
          demo,
          sources: sources.map((s) => ({ documentId: s.documentId, title: s.title, content: s.content.slice(0, 400) })),
        });

        let full = "";
        let inputTokens = 0;
        let outputTokens = 0;

        if (demo) {
          const answer = demoAnswer(userText, sources, assistant.character_name || "your assistant");
          for (const piece of answer.match(/\S+\s*/g) || []) {
            full += piece;
            send({ type: "text", text: piece });
            await new Promise((r) => setTimeout(r, 12));
          }
        } else {
          const context = formatContext(sources);
          const lastUser = context
            ? `<knowledge_base>\n${context}\n</knowledge_base>\n\n${userText}`
            : userText;
          const messages: ChatTurn[] = [...history, { role: "user", content: lastUser }];
          const character = characterPrompt({ ...assistant, brand: assistant.brand_name || assistant.name });
          const result = streamChat({ character, system: assistant.system_prompt, messages, signal: abort.signal });
          // streamText reports failures as stream parts instead of throwing, so surface them here.
          for await (const part of result.fullStream) {
            if (part.type === "text-delta") {
              full += part.text;
              send({ type: "text", text: part.text });
            } else if (part.type === "error") {
              throw part.error;
            }
          }
          const [usage, finishReason] = await Promise.all([result.totalUsage, result.finishReason]);
          inputTokens = usage.inputTokens || 0;
          outputTokens = usage.outputTokens || 0;
          if (finishReason === "content-filter") {
            const note = full ? "\n\n_(Response stopped.)_" : "Sorry — I can't help with that request.";
            full += note;
            send({ type: "text", text: note });
          } else if (finishReason === "length") {
            const note = "\n\n_(Response truncated.)_";
            full += note;
            send({ type: "text", text: note });
          }
        }

        const messageId = newId("msg");
        conn
          .prepare(
            "INSERT INTO messages (id, conversation_id, role, content, sources, input_tokens, output_tokens, created_at) VALUES (?, ?, 'assistant', ?, ?, ?, ?, ?)",
          )
          .run(
            messageId,
            conversation.id,
            full,
            JSON.stringify(sources.map((s) => ({ documentId: s.documentId, title: s.title }))),
            inputTokens,
            outputTokens,
            now(),
          );
        conn.prepare("UPDATE conversations SET updated_at = ? WHERE id = ?").run(now(), conversation.id);
        recordMessageUsage(owner.id, inputTokens, outputTokens);
        send({ type: "done", messageId });
      } catch (err) {
        let msg = err instanceof Error ? err.message : "Something went wrong";
        // Gateway and provider errors (GatewayError, APICallError) both expose statusCode.
        const status = (err as { statusCode?: number } | null)?.statusCode;
        const aborted = abort.signal.aborted || (err instanceof Error && err.name === "AbortError");
        if (status === 401 || status === 403) msg = "The AI provider rejected the API key. Check AI_GATEWAY_API_KEY.";
        else if (status === 429) msg = "The AI provider is rate limiting requests. Please retry in a moment.";
        else if (status) msg = `AI provider error (${status}). Please try again.`;
        if (!(err instanceof Error && err.name === "LimitError") && !aborted) console.error("[chat]", err);
        try {
          send({ type: "error", error: msg });
        } catch {}
      } finally {
        try {
          controller.close();
        } catch {}
      }
    },
    cancel() {
      abort.abort();
    },
  });
}

export const ndjsonHeaders = {
  "Content-Type": "application/x-ndjson; charset=utf-8",
  "Cache-Control": "no-cache, no-transform",
  "X-Accel-Buffering": "no",
};
