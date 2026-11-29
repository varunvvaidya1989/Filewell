import { BookOpen } from "lucide-react";
import type { Message } from "@/lib/db";
import { Markdown } from "./Markdown";
import { fmtDate } from "./ui";

export function Transcript({ messages, color }: { messages: Message[]; color: string }) {
  if (!messages.length) return <p className="text-sm text-slate-400">No messages.</p>;
  return (
    <div className="space-y-4">
      {messages.map((m) => {
        const sources = m.sources ? (JSON.parse(m.sources) as { title: string }[]) : [];
        return m.role === "user" ? (
          <div key={m.id} className="flex flex-col items-end">
            <div className="max-w-[85%] rounded-2xl rounded-br-md px-4 py-2.5 text-white text-sm whitespace-pre-wrap" style={{ background: color }}>
              {m.content}
            </div>
            <span className="text-[11px] text-slate-400 mt-1">{fmtDate(m.created_at)}</span>
          </div>
        ) : (
          <div key={m.id} className="flex flex-col items-start">
            <div className="max-w-[90%] rounded-2xl rounded-bl-md px-4 py-2.5 bg-slate-50 border border-slate-200">
              <Markdown>{m.content}</Markdown>
              {sources.length > 0 && (
                <p className="mt-2 pt-2 border-t border-slate-200 text-xs text-slate-500 flex items-center gap-1">
                  <BookOpen size={11} /> {[...new Set(sources.map((s) => s.title))].join(", ")}
                </p>
              )}
            </div>
            <span className="text-[11px] text-slate-400 mt-1">
              {fmtDate(m.created_at)}
              {m.output_tokens > 0 && ` · ${m.input_tokens + m.output_tokens} tokens`}
            </span>
          </div>
        );
      })}
    </div>
  );
}
