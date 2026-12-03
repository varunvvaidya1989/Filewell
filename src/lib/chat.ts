import "server-only";
import type { ModelMessage } from "ai";
import { db, now, type Assistant, type Conversation, type Message, type User } from "./db";
import { newId } from "./ids";
import { retrieveForTurn, formatContext, type Source } from "./rag";
import { AGENT_INSTRUCTIONS, MODEL, RAG_INSTRUCTIONS, agentModelId, llmConfigured, streamChat, type ChatTurn } from "./llm";
import { agentAllowed, assertCanSendMessage, recordMessageUsage, recordModelCall } from "./usage";
import { planFor } from "./plans";
import { characterPrompt } from "./character";
import { businessPrompt, parseBusiness } from "./business";
import { playbookPrompt } from "./playbook";
import { t as tr, type Locale } from "./i18n/widget";
import { startWaiting } from "./handoff";
import {
  checkOutput,
  classifyConfirmation,
  classifyInput,
  instructionLeakDetector,
  isBlocked,
  quickScreen,
  refusalKey,
  type GuardContext,
  type GuardResult,
} from "./guardrails";
import { buildTurnTools, findTool, providerNotes } from "./agent/registry";
import { getPending, resolvePending, withdraw, type Resolution } from "./agent/confirm";
import { cardText } from "./agent/confirm-card";
import { runAgentLoop } from "./agent/loop";
import { turnContext } from "./agent/prompt";
import { TurnBlocked, type AgentEvent, type Channel, type ConfirmCard, type IdentityVia, type ToolActivity, type ToolContext, type TurnState } from "./agent/types";

export type StreamEvent =
  | { type: "meta"; conversationId: string; sources: Pick<Source, "documentId" | "title" | "content">[]; demo: boolean }
  | { type: "text"; text: string }
  /** A guardrail replaced the reply that was streamed so far. */
  | { type: "replace"; text: string }
  /** A guardrail acted on this turn (shown to agencies in the playground and inbox). */
  | { type: "guard"; stage: GuardResult["stage"]; verdict: GuardResult["verdict"]; reason: string }
  /** WhatsApp: the customer asked for a person and the chat was handed to the business. */
  | { type: "handoff" }
  /** Agentic mode: tool activity (input/output only in the playground). */
  | AgentEvent
  /** Agentic mode: a write waits for the customer's confirmation. */
  | { type: "confirm_request"; card: ConfirmCard }
  /** Agentic mode: the customer's answer to an earlier card was applied. */
  | { type: "confirm_resolved"; id: string; status: "committed" | "declined" | "expired" | "failed" }
  | { type: "done"; messageId: string }
  | { type: "error"; error: string };

/** A structured answer to a confirmation card (widget button, WhatsApp reply button). */
export type TurnAction = { confirm?: { id: string; decision: "yes" | "no" } | null };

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

type Usage = {
  inputTokens?: number;
  outputTokens?: number;
  inputTokenDetails?: { cacheReadTokens?: number; cacheWriteTokens?: number };
  outputTokenDetails?: { reasoningTokens?: number };
};
const usageOf = (model: string, u: Usage | undefined) => ({
  model,
  inputTokens: u?.inputTokens || 0,
  outputTokens: u?.outputTokens || 0,
  cacheReadTokens: u?.inputTokenDetails?.cacheReadTokens || 0,
  cacheWriteTokens: u?.inputTokenDetails?.cacheWriteTokens || 0,
  reasoningTokens: u?.outputTokenDetails?.reasoningTokens || 0,
});

/** Runs one chat turn and returns an NDJSON stream of StreamEvents. */
export function runChatTurn(opts: {
  assistant: Assistant;
  owner: User;
  conversation: Conversation;
  userText: string;
  /** Language for fixed notes and visitor-facing errors (website widget, WhatsApp). */
  locale?: Locale;
  /** Agentic mode: a button answer to a confirmation card. */
  action?: TurnAction;
}): ReadableStream<Uint8Array> {
  const { assistant, owner, conversation } = opts;
  const locale: Locale = opts.locale || "en";
  // Website and WhatsApp visitors get a friendly message; agencies in the playground see details.
  const forVisitor = conversation.source !== "app";
  const channel: Channel = conversation.source;
  const brand = assistant.brand_name || assistant.name;
  const refusal = (g: GuardResult) => tr(locale, refusalKey(g), { brand });
  const enc = new TextEncoder();
  const abort = new AbortController();
  // A button answer skips the text checks, so it only counts for a real card of this conversation,
  // and what's recorded (and seen by the model) is the card's own label, never text the client sent.
  const tapped = opts.action?.confirm || null;
  const card = tapped ? getPending(tapped.id, conversation.id) : null;
  const button = card ? tapped : null;
  const userText = button && card ? buttonLabel(card.card_json, button.decision) : opts.userText;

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
      const saveAssistant = (
        content: string,
        sources: Source[],
        tokens: { input: number; output: number },
        guard: GuardResult | null,
        agent?: { tools: ToolActivity[]; steps: number },
      ) => {
        const id = newId("msg");
        conn
          .prepare(
            "INSERT INTO messages (id, conversation_id, role, content, sources, input_tokens, output_tokens, guardrail, tools, steps, created_at) VALUES (?, ?, 'assistant', ?, ?, ?, ?, ?, ?, ?, ?)",
          )
          .run(
            id,
            conversation.id,
            content,
            JSON.stringify(sources.map((s) => ({ documentId: s.documentId, title: s.title }))),
            tokens.input,
            tokens.output,
            guard ? JSON.stringify(guard) : null,
            agent?.tools.length ? JSON.stringify(agent.tools) : null,
            agent?.steps || 0,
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
        const plan = planFor(owner.plan);
        // Agentic mode needs a paid plan and the month's fair-use allowance; otherwise the turn runs as RAG.
        const agentic = assistant.mode === "agentic" && !demo && agentAllowed(owner);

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
        // A button answer to a confirmation card is not free text, so it skips the text checks.
        const quick = guardOn && !button ? quickScreen(userText) : null;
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
          guardOn && !demo && !button
            ? classifyInput(guardCtx, history, userText, abort.signal).catch((e) => {
                if (!abort.signal.aborted) console.error("[guard:input]", e);
                return null;
              })
            : Promise.resolve(null);
        // Agentic mode: tools wait for this gate, so a blocked message never runs one.
        const gate = inputCheck.then((g) => {
          if (isBlocked(g)) throw new TurnBlocked();
        });
        gate.catch(() => {});

        // Short follow-ups ("and on Sunday?") are searched alone and together with the previous question.
        const previousQuestion = [...history].reverse().find((m) => m.role === "user")?.content;
        const sources = button ? [] : await retrieveForTurn(assistant.id, userText, previousQuestion);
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
        let turn: TurnState | null = null;
        // The turn's tool context, kept for withdrawing a proposal if the reply is then blocked.
        let turnCtx: Omit<ToolContext, "signal"> | null = null;
        let steps = 0;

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
          const details = businessPrompt(parseBusiness(assistant.business_profile), brand);
          const persona = characterPrompt({ ...assistant, brand });
          const character = details ? `${persona}\n\n${details}` : persona;
          const gen = new AbortController();
          abort.signal.addEventListener("abort", () => gen.abort(), { once: true });

          // Text and tool events are held back until the input check allows the message.
          let decided = !guardOn || !!button;
          let inputGuard: GuardResult | null = null;
          // RAG mode on WhatsApp: a request for a person (in any language) hands the chat to the business.
          // Agentic mode uses the request_human tool instead.
          let handoff = false;
          const pending: StreamEvent[] = [];
          let sentAny = false;
          const flush = () => {
            for (const e of pending.splice(0)) {
              send(e);
              if (e.type === "text") sentAny = true;
            }
          };
          const queue = (e: StreamEvent) => {
            pending.push(e);
            if (decided && !inputGuard && !handoff) flush();
          };

          const modelId = agentic ? agentModelId(assistant.agent_model === "advanced" && plan.advancedModel ? "advanced" : "standard") : MODEL();
          let result: ReturnType<typeof streamChat>;
          let ownerPrompt = assistant.system_prompt;

          if (agentic) {
            const t: TurnState = {
              turnId: newId("trn"),
              evidence: [],
              activity: [],
              proposed: null,
              ended: false,
              handoff: false,
              emit: (e) => queue(e as StreamEvent),
            };
            turn = t;
            const identity = conversation.verified_phone
              ? { phone: conversation.verified_phone, via: (conversation.verified_via || "whatsapp") as IdentityVia }
              : null;
            const ctxBase: Omit<ToolContext, "signal"> = {
              assistant,
              conversation,
              channel,
              identity,
              locale,
              timezone: assistant.timezone || "Asia/Kolkata",
              now: now(),
              turnId: t.turnId,
              playground: channel === "app",
            };
            turnCtx = ctxBase;
            const lookup = (key: string) => findTool(assistant, channel, key);

            // The customer's answer to an earlier confirmation card, if any.
            let resolution: Resolution = { kind: "none" };
            try {
              resolution = await resolvePending({
                assistant,
                conversation,
                ctx: ctxBase,
                lookup,
                button,
                text: userText,
                classify: (card, text) => classifyConfirmation(cardText(card), text, abort.signal),
                // A typed "yes" only commits once the input check has allowed the message.
                beforeCommit: () => (button ? Promise.resolve() : gate),
              });
            } catch (e) {
              if (!(e instanceof TurnBlocked)) throw e;
            }
            if (resolution.kind === "committed") {
              t.evidence.push(`[tool:${resolution.card.title}] ${resolution.outcome.text || JSON.stringify(resolution.outcome.data)}`);
              queue({ type: "confirm_resolved", id: resolution.card.id, status: "committed" });
            } else if (resolution.kind === "declined" || resolution.kind === "expired" || resolution.kind === "failed")
              queue({ type: "confirm_resolved", id: resolution.card.id, status: resolution.kind });

            const { tools } = buildTurnTools({ ...ctxBase, signal: gen.signal }, gate, t);
            ownerPrompt = [assistant.system_prompt, assistant.playbook].filter(Boolean).join("\n\n");
            const system = [RAG_INSTRUCTIONS, AGENT_INSTRUCTIONS, character, playbookPrompt(assistant.playbook, brand), assistant.system_prompt]
              .filter(Boolean)
              .join("\n\n");
            const kb = context ? `<knowledge_base>\n${context}\n</knowledge_base>\n\n` : "";
            const notes = providerNotes(assistant, channel);
            const lastUser = `${turnContext({ assistant, conversation, channel, now: ctxBase.now, resolution, notes })}\n\n${kb}${userText}`;
            const messages = [...history, { role: "user", content: lastUser }] as ModelMessage[];
            result = runAgentLoop({ modelId, system, messages, tools, maxSteps: Math.max(2, plan.maxSteps), turn: t, signal: gen.signal }) as unknown as ReturnType<
              typeof streamChat
            >;
          } else {
            const lastUser = context ? `<knowledge_base>\n${context}\n</knowledge_base>\n\n${userText}` : userText;
            const messages: ChatTurn[] = [...history, { role: "user", content: lastUser }];
            result = streamChat({ character, system: assistant.system_prompt, messages, signal: gen.signal });
          }

          void inputCheck.then((g) => {
            decided = true;
            if (isBlocked(g)) {
              inputGuard = g;
              gen.abort();
            } else if (!agentic && g?.wantsHuman && conversation.source === "whatsapp" && conversation.mode === "ai") {
              handoff = true;
              gen.abort();
            } else flush();
          });

          // Guardrail 3: stop as soon as the reply starts repeating the assistant's instructions.
          // Business details are left out: they are there to be told to customers. Text from the
          // knowledge base and from this turn's tool results is allowed.
          const makeLeaks = () =>
            guardOn
              ? instructionLeakDetector(
                  agentic ? [RAG_INSTRUCTIONS, AGENT_INSTRUCTIONS, persona] : [RAG_INSTRUCTIONS, persona],
                  ownerPrompt,
                  [...sources.map((s) => s.content), ...(turn?.evidence || [])].join("\n\n"),
                )
              : () => false;
          let leaks = makeLeaks();
          if (turn) turn.onEvidence = () => (leaks = makeLeaks());
          let leakGuard: GuardResult | null = null;
          let stepBoundary = false;

          try {
            for await (const part of result.fullStream as AsyncIterable<{ type: string; text?: string; error?: unknown; usage?: Usage }>) {
              if (part.type === "text-delta") {
                let text = part.text || "";
                // Text from a later step starts a new paragraph.
                if (stepBoundary && full && text && !full.endsWith("\n")) text = `\n\n${text.replace(/^\s+/, "")}`;
                if (text) stepBoundary = false;
                full += text;
                if (leaks(full)) {
                  leakGuard = { stage: "output", verdict: "reveals_instructions", reason: "Reply repeated the assistant's instructions", by: "rule" };
                  gen.abort();
                  break;
                }
                queue({ type: "text", text });
              } else if (part.type === "finish-step") {
                steps++;
                stepBoundary = true;
                if (agentic) recordModelCall(owner.id, { assistantId: assistant.id, conversationId: conversation.id }, usageOf(modelId, part.usage));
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
          const toolCtx = turnCtx ? { ...turnCtx, now: now() } : null;
          if (inputGuard) {
            // Nothing from the main reply was shown (it was held back), so just send the refusal.
            const g = inputGuard as GuardResult;
            if (turn?.proposed && toolCtx) await withdraw(turn.proposed.id, (k) => findTool(assistant, channel, k), toolCtx);
            saveUser(g);
            const text = refusal(g);
            send({ type: "text", text });
            announce(g);
            send({ type: "done", messageId: saveAssistant(text, [], { input: 0, output: 0 }, g) });
            return;
          }
          saveUser(null);
          if (handoff || turn?.handoff) {
            // Acknowledge, pause the assistant, and flag the chat for the business in the inbox.
            if (handoff) startWaiting(conversation.id);
            flush();
            const text = full.trim() ? "" : tr(locale, "handoffAck", { brand });
            if (text) send({ type: "text", text });
            send({ type: "handoff" });
            send({
              type: "done",
              messageId: saveAssistant(full + text, [], { input: 0, output: 0 }, null, turn ? { tools: turn.activity, steps } : undefined),
            });
            return;
          }

          if (leakGuard) {
            outputGuard = leakGuard;
          } else {
            flush();
            const [usage, finishReason] = await Promise.all([result.totalUsage, result.finishReason]);
            inputTokens = usage.inputTokens || 0;
            outputTokens = usage.outputTokens || 0;
            if (!agentic) recordModelCall(owner.id, { assistantId: assistant.id, conversationId: conversation.id }, usageOf(modelId, usage as Usage));
            if (finishReason === "content-filter") {
              const note = full ? `\n\n_${tr(locale, "stopped")}_` : tr(locale, "cantHelp");
              full += note;
              send({ type: "text", text: note });
            } else if (finishReason === "length") {
              const note = `\n\n_${tr(locale, "truncated")}_`;
              full += note;
              send({ type: "text", text: note });
            } else if (turn && !full.trim()) {
              // The model ended without a reply (step cap, or only tool calls): use a fixed line.
              const note = turn.proposed ? tr(locale, "confirmAsk") : tr(locale, "agentFallback", { brand });
              full = note;
              send({ type: "text", text: note });
            }
            // Guardrail 4: review the finished reply. WhatsApp only sends replies after this,
            // and the widget swaps a failed reply for the refusal.
            if (guardOn && full.trim()) {
              const sourcesText = [...sources.map((s, i) => `[${i + 1}] ${s.title}\n${s.content}`), ...(turn?.evidence || []), ...(turn?.customerEvidence || [])].join("\n\n");
              const checked = await checkOutput(guardCtx, userText, full, sourcesText, history, abort.signal).catch((e) => {
                if (!abort.signal.aborted) console.error("[guard:output]", e);
                return null;
              });
              if (isBlocked(checked)) outputGuard = checked;
            }
          }

          if (outputGuard) {
            // A blocked reply never comes with a confirmation card.
            if (turn?.proposed && toolCtx) {
              await withdraw(turn.proposed.id, (k) => findTool(assistant, channel, k), toolCtx);
              turn.proposed = null;
            }
            full = refusal(outputGuard);
            send(sentAny ? { type: "replace", text: full } : { type: "text", text: full });
            announce(outputGuard);
          } else if (turn?.proposed) {
            send({ type: "confirm_request", card: turn.proposed });
          }
        }

        const messageId = saveAssistant(
          full,
          outputGuard ? [] : sources,
          { input: inputTokens, output: outputTokens },
          outputGuard,
          turn ? { tools: turn.activity, steps } : undefined,
        );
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

/** The label of a card's button ("Confirm" / "Cancel"), from the card as it was shown. */
function buttonLabel(cardJson: string, decision: "yes" | "no"): string {
  try {
    const card = JSON.parse(cardJson) as { actions?: { id: string; label: string }[] };
    const label = card.actions?.find((a) => a.id === decision)?.label;
    if (label) return label.slice(0, 40);
  } catch {
    /* fall through */
  }
  return decision === "yes" ? "Yes" : "No";
}
