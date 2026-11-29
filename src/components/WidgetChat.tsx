"use client";
import { useEffect, useState } from "react";
import { RotateCcw } from "lucide-react";
import { ChatPanel, type UIMessage } from "./ChatPanel";

const store = {
  get(k: string) {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set(k: string, v: string) {
    try {
      localStorage.setItem(k, v);
    } catch {}
  },
  del(k: string) {
    try {
      localStorage.removeItem(k);
    } catch {}
  },
};

export function WidgetChat(props: {
  publicKey: string;
  brand: string;
  characterName: string;
  role: string;
  avatar: string;
  color: string;
  welcome: string;
  showBranding: boolean;
}) {
  const [ready, setReady] = useState(false);
  const [visitorId, setVisitorId] = useState("");
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [initial, setInitial] = useState<UIMessage[]>([]);
  const [key, setKey] = useState(0);
  const convKey = `fw_conv_${props.publicKey}`;

  useEffect(() => {
    let v = store.get("fw_visitor");
    if (!v) {
      v = crypto.randomUUID();
      store.set("fw_visitor", v);
    }
    setVisitorId(v);
    const c = store.get(convKey);
    if (!c) {
      setReady(true);
      return;
    }
    fetch(`/api/widget/${props.publicKey}/conversation?visitorId=${v}&conversationId=${c}`)
      .then((r) => r.json())
      .then((d: { messages?: { id: string; role: "user" | "assistant"; content: string; sources: string | null }[] }) => {
        if (d.messages?.length) {
          setConversationId(c);
          setInitial(d.messages.map((m) => ({ ...m, sources: m.sources ? JSON.parse(m.sources) : undefined })));
        }
      })
      .catch(() => {})
      .finally(() => setReady(true));
  }, [convKey, props.publicKey]);

  function reset() {
    store.del(convKey);
    setConversationId(null);
    setInitial([]);
    setKey((k) => k + 1);
  }

  return (
    <div className="flex flex-col h-dvh bg-white">
      <header className="flex items-center gap-3 px-4 py-3 text-white shrink-0" style={{ background: props.color }}>
        <span className="relative shrink-0">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={props.avatar} alt="" className="h-10 w-10 rounded-full object-cover bg-white ring-2 ring-white/40" />
          <span className="absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full bg-emerald-400 ring-2" style={{ ["--tw-ring-color" as string]: props.color }} />
        </span>
        <div className="flex-1 min-w-0">
          <div className="text-sm font-semibold truncate">{props.characterName}</div>
          <div className="text-xs text-white/80 truncate">
            {props.role ? `${props.role[0].toUpperCase()}${props.role.slice(1)} · ` : ""}
            {props.brand}
          </div>
        </div>
        <button onClick={reset} title="Start a new conversation" aria-label="New conversation" className="p-1.5 rounded-md hover:bg-white/15">
          <RotateCcw size={16} />
        </button>
      </header>
      <div className="flex-1 min-h-0">
        {ready && visitorId && (
          <ChatPanel
            key={key}
            compact
            endpoint={`/api/widget/${props.publicKey}/chat`}
            extraBody={{ visitorId }}
            conversationId={conversationId}
            initialMessages={initial}
            welcome={props.welcome}
            brandColor={props.color}
            character={{ name: props.characterName, avatar: props.avatar }}
            onConversation={(id) => {
              setConversationId(id);
              store.set(convKey, id);
            }}
          />
        )}
      </div>
      {props.showBranding && (
        <a href="/" target="_blank" className="block text-center text-[11px] text-slate-400 hover:text-slate-600 pb-2 bg-white">
          Powered by Filewell
        </a>
      )}
    </div>
  );
}
