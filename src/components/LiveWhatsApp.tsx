"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Bot, Hand, Send, UserRound } from "lucide-react";
import { api } from "@/lib/client";
import type { Message } from "@/lib/db";
import { Transcript } from "./Transcript";
import { Badge, Button, Textarea } from "./ui";

type MessageView = Message & { author_name: string | null };
type Handoff = { mode: "ai" | "waiting" | "human"; handledBy: string | null; needsReply: boolean; windowOpen: boolean; canReply: boolean };

const POLL_MS = 4000;

/** A WhatsApp conversation in the inbox, kept up to date, with take-over and reply controls. */
export function LiveWhatsApp(props: { conversationId: string; initialMessages: MessageView[]; initialHandoff: Handoff; color: string; avatar?: string }) {
  const router = useRouter();
  const [messages, setMessages] = useState(props.initialMessages);
  const [handoff, setHandoff] = useState(props.initialHandoff);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const bottomRef = useRef<HTMLDivElement>(null);
  const lastCount = useRef(props.initialMessages.length);

  const refresh = useCallback(async () => {
    try {
      const r = await api<{ messages: MessageView[]; handoff: Handoff }>(`/api/conversations/${props.conversationId}`);
      setMessages(r.messages);
      setHandoff(r.handoff);
    } catch {
      /* keep showing what we have; the next poll will retry */
    }
  }, [props.conversationId]);

  // Poll while the tab is visible, so new customer messages show up without reloading.
  useEffect(() => {
    const id = setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, POLL_MS);
    return () => clearInterval(id);
  }, [refresh]);

  useEffect(() => {
    if (messages.length !== lastCount.current) {
      lastCount.current = messages.length;
      bottomRef.current?.scrollIntoView({ block: "end" });
    }
  }, [messages.length]);

  async function act(fn: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    try {
      await fn();
      await refresh();
      router.refresh(); // update the list's "Needs reply" badges
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
  }

  const send = () =>
    act(async () => {
      await api(`/api/conversations/${props.conversationId}/reply`, { method: "POST", json: { text } });
      setText("");
    });

  const status =
    handoff.mode === "waiting" ? (
      <Badge tone="amber">
        <Hand size={12} className="mr-1" /> Customer asked for a person
      </Badge>
    ) : handoff.mode === "human" ? (
      <Badge tone="brand">
        <UserRound size={12} className="mr-1" /> Handled by {handoff.handledBy || "the team"}
      </Badge>
    ) : (
      <Badge tone="slate">
        <Bot size={12} className="mr-1" /> AI is answering
      </Badge>
    );

  return (
    <div>
      <div className="mb-4 flex items-center justify-between gap-3 flex-wrap rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
        <div className="flex items-center gap-2 flex-wrap">
          {status}
          {handoff.needsReply && <Badge tone="red">Needs reply</Badge>}
        </div>
        {handoff.canReply &&
          (handoff.mode === "human" ? (
            <Button variant="secondary" disabled={busy} onClick={() => act(() => api(`/api/conversations/${props.conversationId}/handoff`, { method: "POST", json: { action: "release" } }))}>
              <Bot size={15} /> Hand back to AI
            </Button>
          ) : (
            <Button variant="secondary" disabled={busy} onClick={() => act(() => api(`/api/conversations/${props.conversationId}/handoff`, { method: "POST", json: { action: "take" } }))}>
              <Hand size={15} /> Take over
            </Button>
          ))}
      </div>

      <Transcript messages={messages} color={props.color} avatar={props.avatar} />
      <div ref={bottomRef} />

      {handoff.canReply ? (
        <div className="mt-6 border-t border-slate-200 pt-4">
          {!handoff.windowOpen ? (
            <p className="text-sm text-slate-600 bg-slate-50 border border-slate-200 rounded-md px-3 py-2">
              WhatsApp only lets businesses reply within 24 hours of the customer&apos;s last message. You can reply again when they next write.
            </p>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (text.trim()) send();
              }}
            >
              <label className="block">
                <span className="text-sm font-medium text-slate-800">Reply on WhatsApp</span>
                <Textarea
                  rows={3}
                  value={text}
                  maxLength={4000}
                  onChange={(e) => setText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && text.trim()) {
                      e.preventDefault();
                      send();
                    }
                  }}
                  placeholder="Type your reply to the customer…"
                  className="mt-1.5"
                />
              </label>
              <div className="mt-2 flex items-center justify-between gap-3 flex-wrap">
                <p className="text-xs text-slate-500">
                  {handoff.mode === "human"
                    ? "The AI stays quiet in this chat until you hand it back. If nobody replies for 2 hours, it answers the customer's next message."
                    : "Sending a reply takes over this chat: the AI stops answering until you hand it back."}
                </p>
                <Button type="submit" disabled={busy || !text.trim()}>
                  <Send size={15} /> {busy ? "Sending…" : "Send"}
                </Button>
              </div>
            </form>
          )}
        </div>
      ) : (
        handoff.mode !== "ai" && (
          <p className="mt-6 text-sm text-slate-600 bg-slate-50 border border-slate-200 rounded-md px-3 py-2">
            You can read this chat. To reply to customers, ask the account owner for <span className="font-medium">Reply on WhatsApp</span> access.
          </p>
        )
      )}
      {error && <p role="alert" className="mt-3 text-sm text-red-600 bg-red-50 border border-red-200 rounded-md px-3 py-2">{error}</p>}
    </div>
  );
}
