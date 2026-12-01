import "server-only";
import { db, now, type Assistant, type Conversation, type Message, type User } from "./db";
import { newId } from "./ids";
import { retrieveForTurn, formatContext, type Source } from "./rag";
import { RAG_INSTRUCTIONS, llmConfigured, streamChat, type ChatTurn } from "./llm";
import { assertCanSendMessage, recordMessageUsage } from "./usage";
import { characterPrompt } from "./character";
import { businessPrompt, parseBusiness } from "./business";
import { t as tr, type Locale } from "./i18n/widget";
import { startWaiting } from "./handoff";
import {
  checkOutput,
  classifyInput,
  instructionLeakDetector,
  isBlocked,
  quickScreen,
  refusalKey,
  type GuardContext,
  type GuardResult,
} from "./guardrails";

export type StreamEvent =
  | { type: "meta"; conversationId: string; sources: Pick<Source, "documentId" | "title" | "content">[]; demo: boolean }
  | { type: "text"; text: string }
  /** A guardrail replaced the reply that was streamed so far. */
  | { type: "replace"; text: string }
  /** A guardrail acted on this turn (shown to agencies in the playground and inbox). */
  | { type: "guard"; stage: GuardResult["stage"]; verdict: GuardResult["verdict"]; reason: string }
  /** WhatsApp: the customer asked for a person and the chat was handed to the business. */
  | { type: "handoff" }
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
  /** Language for fixed notes and visitor-facing errors (website widget, WhatsApp). */
  locale?: Locale;
}): ReadableStream<Uint8Array> {
  const { assistant, owner, conversation, userText } = opts;
  const locale: Locale = opts.locale || "en";
  // Website and WhatsApp visitors get a friendly message; agencies in the playground see details.
  const forVisitor = conversation.source !== "app";
  const brand = assistant.brand_name || assistant.name;
  const refusal = (g: GuardResult) => tr(locale, refusalKey(g), { brand });
  const enc = new TextEncoder();
  const abort = new AbortController();

  return new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (e: StreamEvent) => controller.enqueue(enc.encode(JSON.stringify(e) + "\n"));
      const conn = db();
      const saveUser = (guard: GuardResult | null) => {
        conn
          .prepare("INSERT INTO messages (id, conversation_id, role, content, guardrail, created_at) VALUES (?, ?, 'user', ?, ?, ?)")
          .run(newId("msg"), conversation.id, userText, guard ? JSON.stringify(guard) : null, now());
        if (conversation.title === "New conversation")
          conn.prepare("UPDATE conversations SET title = ? WHERE id = ?").run(userText.slice(0, 60), conversation.id);
      };
      const saveAssistant = (content: string, sources: Source[], tokens: { input: number; output: number }, guard: GuardResult | null) => {
        const id = newId("msg");
        conn
          .prepare(
            "INSERT INTO messages (id, conversation_id, role, content, sources, input_tokens, output_tokens, guardrail, created_at) VALUES (?, ?, 'assistant', ?, ?, ?, ?, ?, ?)",
          )
          .run(
            id,
            conversation.id,
            content,
            JSON.stringify(sources.map((s) => ({ documentId: s.documentId, title: s.title }))),
            tokens.input,
            tokens.output,
            guard ? JSON.stringify(guard) : null,
            now(),
          );
        conn.prepare("UPDATE conversations SET updated_at = ? WHERE id = ?").run(now(), conversation.id);
        return id;
      };
      const announce = (g: GuardResult) => send({ type: "guard", stage: g.stage, verdict: g.verdict, reason: g.reason });

      try {
        assertCanSendMessage(owner);
        const guardOn = !!assistant.guardrails;
        const demo = !llmConfigured();

        const rows = (
          conn
            .prepare("SELECT role, content FROM messages WHERE conversation_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ?")
            .all(conversation.id, HISTORY_LIMIT) as Pick<Message, "role" | "content">[]
        ).reverse();
        // Replies a person sent during a hand-off are part of the business's side of the chat.
        // Consecutive turns from the same side are merged (several customer messages in a row are common).
        const history: ChatTurn[] = [];
        for (const r of rows) {
          const role = r.role === "user" ? "user" : "assistant";
          const content = r.role === "agent" ? `(Reply from the team) ${r.content}` : r.content;
          const prev = history[history.length - 1];
          if (prev?.role === role) prev.content += `\n\n${content}`;
          else history.push({ role, content });
        }
        // History must start with a user turn.
        while (history.length && history[0].role !== "user") history.shift();

        // Guardrail 1: obvious manipulation attempts are refused without calling any model.
        const quick = guardOn ? quickScreen(userText) : null;
        if (quick) {
          saveUser(quick);
          send({ type: "meta", conversationId: conversation.id, demo, sources: [] });
          const text = refusal(quick);
          send({ type: "text", text });
          announce(quick);
          // Blocked turns don't count towards the monthly message limit.
          send({ type: "done", messageId: saveAssistant(text, [], { input: 0, output: 0 }, quick) });
          return;
        }

        const guardCtx: GuardContext = {
          assistant,
          documentTitles: (conn.prepare("SELECT title FROM documents WHERE assistant_id = ? ORDER BY created_at DESC LIMIT 30").all(assistant.id) as { title: string }[]).map(
            (d) => d.title,
          ),
        };
        // Guardrail 2: started now so it runs alongside retrieval and the main answer.
        // If the check itself fails we let the message through (the main instructions also limit scope).
        const inputCheck: Promise<GuardResult | null> =
          guardOn && !demo
            ? classifyInput(guardCtx, history, userText, abort.signal).catch((e) => {
                if (!abort.signal.aborted) console.error("[guard:input]", e);
                return null;
              })
            : Promise.resolve(null);

        // Short follow-ups ("and on Sunday?") are searched alone and together with the previous question.
        const previousQuestion = [...history].reverse().find((m) => m.role === "user")?.content;
        const sources = await retrieveForTurn(assistant.id, userText, previousQuestion);
        send({
          type: "meta",
          conversationId: conversation.id,
          demo,
          sources: sources.map((s) => ({ documentId: s.documentId, title: s.title, content: s.content.slice(0, 400) })),
        });

        let full = "";
        let inputTokens = 0;
        let outputTokens = 0;
        let outputGuard: GuardResult | null = null;

        if (demo) {
          saveUser(null);
          const answer = demoAnswer(userText, sources, assistant.character_name || "your assistant");
          for (const piece of answer.match(/\S+\s*/g) || []) {
            full += piece;
            send({ type: "text", text: piece });
            await new Promise((r) => setTimeout(r, 12));
          }
        } else {
          const context = formatContext(sources);
          const lastUser = context ? `<knowledge_base>\n${context}\n</knowledge_base>\n\n${userText}` : userText;
          const messages: ChatTurn[] = [...history, { role: "user", content: lastUser }];
          const details = businessPrompt(parseBusiness(assistant.business_profile), brand);
          const persona = characterPrompt({ ...assistant, brand });
          const character = details ? `${persona}\n\n${details}` : persona;
          const gen = new AbortController();
          abort.signal.addEventListener("abort", () => gen.abort(), { once: true });
          const result = streamChat({ character, system: assistant.system_prompt, messages, signal: gen.signal });

          // Text is held back until the input check allows the message.
          let decided = !guardOn;
          let inputGuard: GuardResult | null = null;
          // On WhatsApp, a request for a person (in any language) hands the chat to the business.
          let handoff = false;
          void inputCheck.then((g) => {
            decided = true;
            if (isBlocked(g)) {
              inputGuard = g;
              gen.abort();
            } else if (g?.wantsHuman && conversation.source === "whatsapp" && conversation.mode === "ai") {
              handoff = true;
              gen.abort();
            }
          });
          const pending: string[] = [];
          let sentAny = false;
          const flush = () => {
            if (pending.length) {
              send({ type: "text", text: pending.join("") });
              pending.length = 0;
              sentAny = true;
            }
          };
          // Guardrail 3: stop as soon as the reply starts repeating the assistant's instructions.
          // Business details are left out: they are there to be told to customers.
          const leaks = guardOn
            ? instructionLeakDetector([RAG_INSTRUCTIONS, persona], assistant.system_prompt, sources.map((s) => s.content).join("\n\n"))
            : () => false;
          let leakGuard: GuardResult | null = null;

          try {
            for await (const part of result.fullStream) {
              if (part.type === "text-delta") {
                full += part.text;
                if (leaks(full)) {
                  leakGuard = { stage: "output", verdict: "reveals_instructions", reason: "Reply repeated the assistant's instructions", by: "rule" };
                  gen.abort();
                  break;
                }
                pending.push(part.text);
                if (decided && !inputGuard && !handoff) flush();
              } else if (part.type === "error") {
                throw part.error;
              } else if (part.type === "abort") {
                break;
              }
            }
          } catch (e) {
            // Aborting the generation for a guardrail is expected; anything else is a real error.
            if (!inputGuard && !leakGuard && !handoff) throw e;
          }

          await inputCheck; // make sure the input decision is in before deciding what to show
          if (inputGuard) {
            // Nothing from the main reply was shown (it was held back), so just send the refusal.
            const g = inputGuard as GuardResult;
            saveUser(g);
            const text = refusal(g);
            send({ type: "text", text });
            announce(g);
            send({ type: "done", messageId: saveAssistant(text, [], { input: 0, output: 0 }, g) });
            return;
          }
          saveUser(null);
          if (handoff) {
            // Acknowledge, pause the assistant, and flag the chat for the business in the inbox.
            startWaiting(conversation.id);
            const text = tr(locale, "handoffAck", { brand });
            send({ type: "text", text });
            send({ type: "handoff" });
            send({ type: "done", messageId: saveAssistant(text, [], { input: 0, output: 0 }, null) });
            return;
          }

          if (leakGuard) {
            outputGuard = leakGuard;
          } else {
            flush();
            const [usage, finishReason] = await Promise.all([result.totalUsage, result.finishReason]);
            inputTokens = usage.inputTokens || 0;
            outputTokens = usage.outputTokens || 0;
            if (finishReason === "content-filter") {
              const note = full ? `\n\n_${tr(locale, "stopped")}_` : tr(locale, "cantHelp");
              full += note;
              send({ type: "text", text: note });
            } else if (finishReason === "length") {
              const note = `\n\n_${tr(locale, "truncated")}_`;
              full += note;
              send({ type: "text", text: note });
            }
            // Guardrail 4: review the finished reply. WhatsApp only sends replies after this,
            // and the widget swaps a failed reply for the refusal.
            if (guardOn && full.trim()) {
              const sourcesText = sources.map((s, i) => `[${i + 1}] ${s.title}\n${s.content}`).join("\n\n");
              const checked = await checkOutput(guardCtx, userText, full, sourcesText, history, abort.signal).catch((e) => {
                if (!abort.signal.aborted) console.error("[guard:output]", e);
                return null;
              });
              if (isBlocked(checked)) outputGuard = checked;
            }
          }

          if (outputGuard) {
            full = refusal(outputGuard);
            send(sentAny ? { type: "replace", text: full } : { type: "text", text: full });
            announce(outputGuard);
          }
        }

        const messageId = saveAssistant(full, outputGuard ? [] : sources, { input: inputTokens, output: outputTokens }, outputGuard);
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
        if (forVisitor) msg = tr(locale, err instanceof Error && err.name === "LimitError" ? "tempUnavailable" : "cantAnswerNow");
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
