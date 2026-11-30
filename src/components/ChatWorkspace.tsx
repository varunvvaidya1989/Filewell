"use client";
import { useCallback, useEffect, useState } from "react";
import { MessageSquarePlus, PanelLeft, Pencil, Trash2 } from "lucide-react";
import { api } from "@/lib/client";
import { ChatPanel, type PromptOption, type UIMessage } from "./ChatPanel";
import { cx } from "./ui";

type Conv = { id: string; title: string; updated_at: number; message_count: number };
type Msg = { id: string; role: "user" | "assistant"; content: string; sources: string | null };

export function ChatWorkspace(props: {
  assistantId: string;
  welcome: string;
  brandColor: string;
  prompts: PromptOption[];
  character: { name: string; avatar: string };
}) {
  const [convs, setConvs] = useState<Conv[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [initial, setInitial] = useState<UIMessage[]>([]);
  const [panelKey, setPanelKey] = useState("new");
  const [showList, setShowList] = useState(false);

  const refresh = useCallback(async () => {
    const { conversations } = await api<{ conversations: Conv[] }>(`/api/assistants/${props.assistantId}/conversations?source=app`);
    setConvs(conversations);
  }, [props.assistantId]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  async function open(id: string) {
    const { messages } = await api<{ messages: Msg[] }>(`/api/conversations/${id}`);
    setInitial(
      messages.map((m) => ({ id: m.id, role: m.role, content: m.content, sources: m.sources ? JSON.parse(m.sources) : undefined })),
    );
    setActiveId(id);
    setPanelKey(id);
    setShowList(false);
  }

  function newChat() {
    setActiveId(null);
    setInitial([]);
    setPanelKey(`new-${Date.now()}`);
    setShowList(false);
  }

  async function rename(c: Conv) {
    const title = prompt("Rename conversation", c.title);
    if (!title?.trim()) return;
    await api(`/api/conversations/${c.id}`, { method: "PATCH", json: { title } });
    refresh();
  }

  async function remove(c: Conv) {
    if (!confirm(`Delete "${c.title}"?`)) return;
    await api(`/api/conversations/${c.id}`, { method: "DELETE" });
    if (c.id === activeId) newChat();
    refresh();
  }

  return (
    <div className="flex flex-1 min-h-0 h-[calc(100vh-10.5rem)] lg:h-[calc(100vh-7rem)] relative">
      <aside
        className={cx(
          "w-72 shrink-0 border-r border-slate-200 bg-white flex-col",
          showList ? "flex absolute inset-y-0 left-0 z-20 shadow-xl" : "hidden md:flex",
        )}
        aria-label="Conversations"
      >
        <div className="p-3 border-b border-slate-200">
          <button
            onClick={newChat}
            className="w-full flex items-center justify-center gap-2 rounded-lg border border-slate-200 min-h-11 md:min-h-9 text-sm font-medium hover:bg-slate-50"
          >
            <MessageSquarePlus size={16} /> New chat
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-2 space-y-0.5">
          {convs.length === 0 && <p className="text-xs text-slate-500 p-3">No conversations yet.</p>}
          {convs.map((c) => (
            <div
              key={c.id}
              className={cx(
                "group flex items-center rounded-lg text-sm",
                c.id === activeId ? "bg-brand-50 text-brand-800" : "hover:bg-slate-100 text-slate-700",
              )}
            >
              <button onClick={() => open(c.id)} className="flex-1 min-w-0 text-left px-3 py-3 md:py-2 truncate" aria-current={c.id === activeId ? "true" : undefined}>
                {c.title}
              </button>
              <div className="flex md:hidden md:group-hover:flex md:group-focus-within:flex pr-1">
                <button onClick={() => rename(c)} className="h-11 w-9 md:h-7 md:w-7 flex items-center justify-center text-slate-500 hover:text-slate-800" aria-label={`Rename ${c.title}`}>
                  <Pencil size={13} />
                </button>
                <button onClick={() => remove(c)} className="h-11 w-9 md:h-7 md:w-7 flex items-center justify-center text-slate-500 hover:text-red-600" aria-label={`Delete ${c.title}`}>
                  <Trash2 size={13} />
                </button>
              </div>
            </div>
          ))}
        </div>
      </aside>
      {showList && <div className="md:hidden absolute inset-0 z-10 bg-slate-900/20" onClick={() => setShowList(false)} />}
      <section className="flex-1 min-w-0 flex flex-col bg-white">
        <div className="md:hidden border-b border-slate-200 px-3 py-2">
          <button onClick={() => setShowList(true)} className="flex items-center gap-1.5 min-h-11 text-sm text-slate-600">
            <PanelLeft size={16} /> Conversations
          </button>
        </div>
        <ChatPanel
          key={panelKey}
          endpoint={`/api/assistants/${props.assistantId}/chat`}
          conversationId={activeId}
          initialMessages={initial}
          welcome={props.welcome}
          brandColor={props.brandColor}
          prompts={props.prompts}
          character={props.character}
          onConversation={(id) => setActiveId(id)}
          onTurnComplete={refresh}
        />
      </section>
    </div>
  );
}
