"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowUp, BookOpen, Square, Sparkles, ChevronDown } from "lucide-react";
import { streamChat, type ChatConfirmCard } from "@/lib/client";
import { Markdown } from "./Markdown";
import { cx } from "./ui";
import { textOn } from "@/lib/color";
import { fmt, widgetStrings, type WidgetKey } from "@/lib/i18n/widget";

/** Text in the chat box; the website widget passes these in the visitor's language. */
export type ChatLabels = Pick<
  Record<WidgetKey, string>,
  "placeholder" | "messageLabel" | "send" | "stop" | "typing" | "typingLabel" | "sources" | "connectionLost" | "agentWorking"
>;

/** One tool call in an agentic turn. Visitors see the title; the playground also sees status and data. */
export type UIToolActivity = { id: string; title: string; tool: string; status?: string; summary?: string; input?: unknown; output?: unknown };
const EN = widgetStrings("en");

export type UIMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  sources?: { documentId?: string; title: string; content?: string }[];
  error?: boolean;
  /** Set when a guardrail blocked the question or replaced the reply (playground shows why). */
  guard?: { stage: "input" | "output"; verdict: string; reason: string };
  /** Agentic mode: tools used in this reply. */
  activity?: UIToolActivity[];
  /** Agentic mode: a summary waiting for the customer's confirmation, and what became of it. */
  card?: ChatConfirmCard;
  cardStatus?: "pending" | "committed" | "declined" | "expired" | "failed";
};

export type PromptOption = { id: string; title: string; content: string };

export function ChatPanel(props: {
  endpoint: string;
  conversationId: string | null;
  initialMessages: UIMessage[];
  extraBody?: Record<string, unknown>;
  welcome?: string;
  brandColor?: string;
  prompts?: PromptOption[];
  compact?: boolean;
  character?: { name: string; avatar: string };
  onConversation?: (id: string) => void;
  onTurnComplete?: () => void;
  labels?: Partial<ChatLabels>;
}) {
  const L: ChatLabels = { ...EN, ...props.labels };
  const color = props.brandColor || "#4f46e5";
  const [messages, setMessages] = useState<UIMessage[]>(props.initialMessages);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [demo, setDemo] = useState(false);
  const [showPrompts, setShowPrompts] = useState(false);
  const convRef = useRef<string | null>(props.conversationId);
  const abortRef = useRef<AbortController | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const taRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [messages]);

  useEffect(() => () => abortRef.current?.abort(), []);

  function autosize() {
    const ta = taRef.current;
    if (!ta) return;
    ta.style.height = "auto";
    ta.style.height = Math.min(ta.scrollHeight, 200) + "px";
  }

  async function send(text: string, confirm?: { id: string; decision: "yes" | "no" }) {
    const message = text.trim();
    if (!message || busy) return;
    setInput("");
    requestAnimationFrame(autosize);
    const asstId = `a${Date.now()}`;
    setMessages((m) => [...m, { id: `u${Date.now()}`, role: "user", content: message }, { id: asstId, role: "assistant", content: "" }]);
    setBusy(true);
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    const patch = (fn: (m: UIMessage) => UIMessage) => setMessages((ms) => ms.map((m) => (m.id === asstId ? fn(m) : m)));
    try {
      for await (const ev of streamChat(props.endpoint, { ...props.extraBody, conversationId: convRef.current, message, confirm }, ctrl.signal)) {
        if (ev.type === "meta") {
          setDemo(ev.demo);
          if (convRef.current !== ev.conversationId) {
            convRef.current = ev.conversationId;
            props.onConversation?.(ev.conversationId);
          }
          patch((m) => ({ ...m, sources: ev.sources }));
        } else if (ev.type === "text") patch((m) => ({ ...m, content: m.content + ev.text }));
        // A guardrail swapped the reply: show the replacement and drop the sources it relied on.
        else if (ev.type === "replace") patch((m) => ({ ...m, content: ev.text, sources: undefined }));
        else if (ev.type === "guard") patch((m) => ({ ...m, guard: { stage: ev.stage, verdict: ev.verdict, reason: ev.reason }, sources: undefined }));
        else if (ev.type === "tool_call")
          patch((m) => ({ ...m, activity: [...(m.activity || []), { id: ev.id, title: ev.title, tool: ev.tool, input: ev.input }] }));
        else if (ev.type === "tool_result")
          patch((m) => ({
            ...m,
            activity: (m.activity || []).map((a) => (a.id === ev.id ? { ...a, status: ev.status, summary: ev.summary, output: ev.output } : a)),
          }));
        else if (ev.type === "confirm_request") patch((m) => ({ ...m, card: ev.card, cardStatus: "pending" }));
        // The answer to an earlier card: mark that card, wherever it is in the chat.
        else if (ev.type === "confirm_resolved")
          setMessages((ms) => ms.map((m) => (m.card?.id === ev.id ? { ...m, cardStatus: ev.status } : m)));
        else if (ev.type === "error") patch((m) => ({ ...m, content: m.content || ev.error, error: !m.content }));
      }
    } catch (e) {
      if ((e as Error).name !== "AbortError") patch((m) => ({ ...m, content: m.content || L.connectionLost, error: !m.content }));
    } finally {
      setBusy(false);
      abortRef.current = null;
      props.onTurnComplete?.();
      taRef.current?.focus();
    }
  }

  const last = messages[messages.length - 1];
  const waiting = busy && last?.role === "assistant" && !last.content;

  return (
    <div className="flex flex-col h-full min-h-0">
      <div ref={scrollRef} className={cx("flex-1 overflow-y-auto", props.compact ? "px-4 py-4" : "px-4 sm:px-8 py-6")}>
        <div className={cx("mx-auto space-y-5", !props.compact && "max-w-3xl")}>
          {props.welcome && (
            <Bubble role="assistant" color={color} avatar={props.character?.avatar}>
              <Markdown>{props.welcome}</Markdown>
            </Bubble>
          )}
          {messages.map((m) => (
            <Bubble key={m.id} role={m.role} color={color} error={m.error} avatar={props.character?.avatar}>
              {m.role === "assistant" && !!m.activity?.length && (
                <ToolActivityList activity={m.activity} detailed={!props.compact} working={busy && m.id === last?.id && !m.content} label={L.agentWorking} />
              )}
              {m.role === "assistant" ? (
                m.content ? (
                  <>
                    <Markdown>{m.content}</Markdown>
                    {m.card && (
                      <ConfirmCardView
                        card={m.card}
                        status={m.cardStatus || "pending"}
                        color={color}
                        disabled={busy || m.id !== last?.id}
                        onAnswer={(a) => send(a.label, { id: m.card!.id, decision: a.id })}
                      />
                    )}
                    {!!m.sources?.length && <Sources sources={m.sources} label={L.sources} />}
                    {/* Agencies testing in the playground see why a guardrail stepped in; visitors don't. */}
                    {m.guard && !props.compact && (
                      <p className="mt-2 pt-2 border-t border-slate-200 text-xs text-amber-800">
                        <span className="font-medium">Guardrail ({m.guard.stage === "input" ? "question blocked" : "reply replaced"}):</span> {m.guard.verdict.replace(/_/g, " ")}. {m.guard.reason}
                      </p>
                    )}
                  </>
                ) : waiting && m.id === last.id ? (
                  <span className="inline-flex items-center gap-2 py-1" aria-label={L.typingLabel}>
                    <span className="inline-flex gap-1">
                      <span className="dot h-1.5 w-1.5 rounded-full bg-slate-400" />
                      <span className="dot h-1.5 w-1.5 rounded-full bg-slate-400" />
                      <span className="dot h-1.5 w-1.5 rounded-full bg-slate-400" />
                    </span>
                    {props.character && <span className="text-xs text-slate-500">{fmt(L.typing, { name: props.character.name })}</span>}
                  </span>
                ) : null
              ) : (
                <p className="text-sm whitespace-pre-wrap">{m.content}</p>
              )}
            </Bubble>
          ))}
        </div>
      </div>

      <div className={cx("border-t border-slate-200 bg-white", props.compact ? "p-3" : "px-4 sm:px-8 py-4")}>
        <div className={cx("mx-auto", !props.compact && "max-w-3xl")}>
          {demo && !props.compact && (
            <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-md px-2.5 py-1.5 mb-2">
              Demo mode: set <code>AI_GATEWAY_API_KEY</code> in <code>.env</code> for real AI answers.
            </p>
          )}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              send(input);
            }}
            className="hh-control relative flex items-end gap-2 rounded-xl border border-slate-200 bg-white p-2 shadow-sm focus-within:border-brand-500 focus-within:ring-2 focus-within:ring-brand-100"
          >
            {!!props.prompts?.length && (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setShowPrompts((s) => !s)}
                  className="flex items-center gap-1 rounded-lg px-2 min-h-11 sm:min-h-8 text-xs font-medium text-slate-600 hover:bg-slate-100"
                  aria-expanded={showPrompts}
                  title="Insert a saved prompt"
                >
                  <Sparkles size={14} /> Prompts <ChevronDown size={12} />
                </button>
                {showPrompts && (
                  <div className="absolute bottom-full left-0 mb-2 w-72 max-h-72 overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-lg z-10">
                    {props.prompts.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        className="block w-full text-left px-3 py-2 hover:bg-slate-50 border-b border-slate-100 last:border-0"
                        onClick={() => {
                          setInput(p.content);
                          setShowPrompts(false);
                          requestAnimationFrame(() => {
                            autosize();
                            taRef.current?.focus();
                          });
                        }}
                      >
                        <div className="text-sm font-medium text-slate-800">{p.title}</div>
                        <div className="text-xs text-slate-500 truncate">{p.content}</div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
            <textarea
              ref={taRef}
              value={input}
              rows={1}
              onChange={(e) => {
                setInput(e.target.value);
                autosize();
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  send(input);
                }
              }}
              placeholder={props.character ? fmt(L.placeholder, { name: props.character.name }) : "Ask a question…"}
              aria-label={L.messageLabel}
              className="flex-1 resize-none bg-transparent px-2 py-2 text-base sm:text-sm focus:outline-none max-h-[200px]"
            />
            {busy ? (
              <button
                type="button"
                onClick={() => abortRef.current?.abort()}
                className="h-11 w-11 sm:h-9 sm:w-9 shrink-0 rounded-lg bg-slate-800 text-white flex items-center justify-center"
                aria-label={L.stop}
              >
                <Square size={14} fill="currentColor" />
              </button>
            ) : (
              <button
                type="submit"
                disabled={!input.trim()}
                className="h-11 w-11 sm:h-9 sm:w-9 shrink-0 rounded-lg flex items-center justify-center disabled:opacity-40"
                style={{ background: color, color: textOn(color) }}
                aria-label={L.send}
              >
                <ArrowUp size={18} />
              </button>
            )}
          </form>
        </div>
      </div>
    </div>
  );
}

function Bubble({
  role,
  color,
  error,
  avatar,
  children,
}: {
  role: "user" | "assistant";
  color: string;
  error?: boolean;
  avatar?: string;
  children: React.ReactNode;
}) {
  if (role === "user")
    return (
      <div className="flex justify-end">
        <div className="hh-bubble hh-bubble-user max-w-[85%] rounded-2xl rounded-br-md px-4 py-2.5 shadow-sm" style={{ background: color, color: textOn(color) }}>
          {children}
        </div>
      </div>
    );
  return (
    <div className="flex justify-start items-end gap-2">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {avatar && <img src={avatar} alt="" className="h-7 w-7 rounded-full shrink-0 mb-0.5 bg-white" />}
      <div
        className={cx(
          "hh-bubble hh-bubble-bot max-w-[88%] rounded-2xl rounded-bl-md px-4 py-2.5 border",
          error ? "bg-red-50 border-red-200 text-red-700" : "bg-slate-50 border-slate-200 text-slate-800",
        )}
      >
        {children}
      </div>
    </div>
  );
}

const STATUS_TEXT: Record<string, string> = {
  ok: "done",
  error: "failed",
  denied: "not allowed",
  timeout: "timed out",
  needs_confirmation: "waiting for confirmation",
  unavailable: "unavailable",
  rate_limited: "limit reached",
};

/** Tools used in a reply. Visitors see what is happening; the playground also sees status, input and output. */
function ToolActivityList({ activity, detailed, working, label }: { activity: UIToolActivity[]; detailed: boolean; working: boolean; label: string }) {
  return (
    <ul className="mb-2 space-y-1 text-xs text-slate-500" aria-live="polite">
      {activity.map((a) => (
        <li key={a.id}>
          {detailed ? (
            <details>
              <summary className="cursor-pointer select-none">
                <span className="font-medium text-slate-700">{a.tool}</span> · {a.status ? STATUS_TEXT[a.status] || a.status : "running…"}
                {a.summary ? ` · ${a.summary}` : ""}
              </summary>
              <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap break-all rounded bg-white border border-slate-200 p-2 text-[11px] text-slate-600">
                {JSON.stringify({ input: a.input, output: a.output }, null, 2)}
              </pre>
            </details>
          ) : (
            <span>
              {a.title}
              {a.status ? "" : "…"}
            </span>
          )}
        </li>
      ))}
      {working && !detailed && <li className="italic">{label}</li>}
    </ul>
  );
}

function ConfirmCardView({
  card,
  status,
  color,
  disabled,
  onAnswer,
}: {
  card: ChatConfirmCard;
  status: NonNullable<UIMessage["cardStatus"]>;
  color: string;
  disabled: boolean;
  onAnswer: (a: ChatConfirmCard["actions"][number]) => void;
}) {
  const open = status === "pending";
  return (
    <div className="mt-3 rounded-xl border border-slate-300 bg-white p-3 text-sm text-slate-800">
      <p className="font-semibold">{card.title}</p>
      {!!card.fields.length && (
        <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
          {card.fields.map((f, i) => (
            <div key={i} className="contents">
              <dt className="text-slate-500">{f.label}</dt>
              <dd className="font-medium break-words">{f.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {card.note && <p className="mt-2 text-xs text-slate-500">{card.note}</p>}
      {open ? (
        <div className="mt-3 flex gap-2 flex-wrap">
          {card.actions.map((a) => (
            <button
              key={a.id}
              type="button"
              disabled={disabled}
              onClick={() => onAnswer(a)}
              className={cx("rounded-lg px-3 min-h-11 sm:min-h-9 text-sm font-medium disabled:opacity-40", a.id === "no" && "border border-slate-300 bg-white text-slate-700")}
              style={a.id === "yes" ? { background: color, color: textOn(color) } : undefined}
            >
              {a.label}
            </button>
          ))}
        </div>
      ) : (
        <p className={cx("mt-2 text-xs font-medium", status === "committed" ? "text-green-700" : "text-slate-500")}>
          {status === "committed" ? "✓ Confirmed" : status === "declined" ? "Not confirmed" : status === "failed" ? "Couldn't be completed" : "Expired"}
        </p>
      )}
    </div>
  );
}

function Sources({ sources, label }: { sources: NonNullable<UIMessage["sources"]>; label: string }) {
  const [open, setOpen] = useState(false);
  const unique = sources.filter((s, i) => sources.findIndex((x) => x.title === s.title) === i);
  return (
    <div className="mt-2 pt-2 border-t border-slate-200">
      <button onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex items-center gap-1.5 text-xs text-slate-600 hover:text-slate-900 min-h-8">
        <BookOpen size={12} /> {fmt(label, { n: unique.length })}
        <ChevronDown size={12} className={cx("transition", open && "rotate-180")} />
      </button>
      {open && (
        <ol className="mt-1.5 space-y-1.5">
          {sources.map((s, i) => (
            <li key={i} className="text-xs text-slate-600">
              <span className="font-medium text-slate-800">
                [{i + 1}] {s.title}
              </span>
              {s.content && <p className="line-clamp-2 text-slate-500">{s.content}</p>}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
