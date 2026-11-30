import { BookOpen, ShieldAlert, UserRound } from "lucide-react";
import type { Message } from "@/lib/db";
import { Markdown } from "./Markdown";
import { fmtDate } from "./ui";
import { textOn } from "@/lib/color";

const GUARD_LABELS: Record<string, string> = {
  off_topic: "Off-topic",
  manipulation: "Tried to manipulate the assistant",
  abusive: "Abusive",
  made_up_facts: "Reply had facts not in the knowledge base",
  reveals_instructions: "Reply revealed instructions",
  unsafe: "Unsafe reply",
};

/** Shown to agencies in the inbox when a guardrail blocked a message or replaced a reply. */
export function GuardNote({ json, align = "start" }: { json: string | null; align?: "start" | "end" }) {
  if (!json) return null;
  let g: { stage?: string; verdict?: string; reason?: string; by?: string };
  try {
    g = JSON.parse(json);
  } catch {
    return null;
  }
  const label = GUARD_LABELS[g.verdict || ""] || g.verdict;
  return (
    <p className={`mt-1 inline-flex items-start gap-1 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-2 py-1 max-w-[85%] ${align === "end" ? "self-end" : ""}`}>
      <ShieldAlert size={12} className="mt-0.5 shrink-0" />
      <span>
        <span className="font-medium">{g.stage === "input" ? "Blocked" : "Reply replaced"}: {label}.</span> {g.reason}
      </span>
    </p>
  );
}

export function Transcript({ messages, color, avatar }: { messages: (Message & { author_name?: string | null })[]; color: string; avatar?: string }) {
  if (!messages.length) return <p className="text-sm text-slate-500">No messages.</p>;
  return (
    <div className="space-y-4">
      {messages.map((m) => {
        const sources = m.sources ? (JSON.parse(m.sources) as { title: string }[]) : [];
        return m.role === "user" ? (
          <div key={m.id} className="flex flex-col items-end">
            <div className="max-w-[85%] rounded-2xl rounded-br-md px-4 py-2.5 text-sm whitespace-pre-wrap" style={{ background: color, color: textOn(color) }}>
              {m.content}
            </div>
            <GuardNote json={m.guardrail} align="end" />
            <span className="text-xs text-slate-500 mt-1">{fmtDate(m.created_at)}</span>
          </div>
        ) : m.role === "agent" ? (
          // A person from the business replying during a WhatsApp hand-off.
          <div key={m.id} className="flex flex-col items-start">
            <div className={`max-w-[85%] rounded-2xl rounded-bl-md px-4 py-2.5 bg-white border-2 text-sm whitespace-pre-wrap ${avatar ? "ml-9" : ""}`} style={{ borderColor: color }}>
              {m.content}
            </div>
            <span className={`text-xs text-slate-500 mt-1 inline-flex items-center gap-1 ${avatar ? "ml-9" : ""}`}>
              <UserRound size={11} /> {m.author_name || "Team member"} · Team · {fmtDate(m.created_at)}
            </span>
          </div>
        ) : (
          <div key={m.id} className="flex flex-col items-start">
            <div className="flex items-end gap-2 max-w-[92%]">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {avatar && <img src={avatar} alt="" className="h-7 w-7 rounded-full shrink-0 mb-0.5" />}
            <div className="rounded-2xl rounded-bl-md px-4 py-2.5 bg-slate-50 border border-slate-200">
              <Markdown>{m.content}</Markdown>
              {sources.length > 0 && (
                <p className="mt-2 pt-2 border-t border-slate-200 text-xs text-slate-500 flex items-center gap-1">
                  <BookOpen size={11} /> {[...new Set(sources.map((s) => s.title))].join(", ")}
                </p>
              )}
            </div>
            </div>
            {m.guardrail && JSON.parse(m.guardrail).stage === "output" && (
              <div className={avatar ? "ml-9" : ""}>
                <GuardNote json={m.guardrail} />
              </div>
            )}
            <span className={`text-xs text-slate-500 mt-1 ${avatar ? "ml-9" : ""}`}>
              {fmtDate(m.created_at)}
              {m.output_tokens > 0 && ` · ${m.input_tokens + m.output_tokens} tokens`}
            </span>
          </div>
        );
      })}
    </div>
  );
}
