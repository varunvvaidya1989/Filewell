import Link from "next/link";
import { Inbox } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { can, requireAssistantPage } from "@/lib/access";
import { db, type Conversation } from "@/lib/db";
import { Badge, EmptyState, cx, fmtDate } from "@/components/ui";
import { Transcript } from "@/components/Transcript";
import { LiveWhatsApp } from "@/components/LiveWhatsApp";
import { AutoRefresh } from "@/components/AutoRefresh";
import { avatarSrc } from "@/components/CharacterAvatar";
import { maskNumber } from "@/lib/whatsapp";
import { NEEDS_REPLY_SQL, needsReplyCount } from "@/lib/handoff";
import { conversationMessages, handoffState } from "@/lib/conversation-view";

type Row = Conversation & { message_count: number; last_message: string | null; needs_reply: number };
type Filter = "all" | "needs" | "widget" | "whatsapp" | "app";

const FILTER_LABELS: Record<Filter, string> = { all: "All", needs: "Needs reply", widget: "Widget", whatsapp: "WhatsApp", app: "Playground" };

export default async function InboxPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ c?: string; source?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const user = await requireUser();
  const { assistant: a, ctx } = requireAssistantPage(user, id, "inbox");
  // Playground chats are internal tests; only people who can use the playground see them.
  const showPlayground = can(ctx, "knowledge");
  const filters: Filter[] = ["all", "needs", "widget", "whatsapp", ...(showPlayground ? (["app"] as const) : [])];
  const source: Filter = (filters as string[]).includes(sp.source || "") ? (sp.source as Filter) : "all";
  const needsCount = needsReplyCount(id);

  const convs = db()
    .prepare(
      `SELECT c.*, (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id) AS message_count,
        (SELECT content FROM messages m WHERE m.conversation_id = c.id AND m.role='user' ORDER BY created_at DESC LIMIT 1) AS last_message,
        (c.source = 'whatsapp' AND ${NEEDS_REPLY_SQL}) AS needs_reply
       FROM conversations c
       WHERE c.assistant_id = @id AND (@showPlayground = 1 OR c.source != 'app')
         AND (@source = 'all' OR (@source = 'needs' AND c.source = 'whatsapp' AND ${NEEDS_REPLY_SQL}) OR c.source = @source)
       ORDER BY c.updated_at DESC LIMIT 300`,
    )
    .all({ id, source, showPlayground: showPlayground ? 1 : 0 }) as Row[];
  const selected = convs.find((c) => c.id === sp.c) || convs[0];
  const messages = selected ? conversationMessages(selected.id) : [];
  const handoff = selected ? handoffState(selected, user) : null;
  const href = (q: { source?: Filter; c?: string }) => {
    const p = new URLSearchParams();
    const s = q.source ?? source;
    if (s !== "all") p.set("source", s);
    if (q.c) p.set("c", q.c);
    const qs = p.toString();
    return `/app/a/${id}/conversations${qs ? `?${qs}` : ""}`;
  };

  return (
    <div className="flex-1 flex flex-col md:flex-row min-h-0 md:h-[calc(100vh-7rem)]">
      <AutoRefresh />
      <aside className="md:w-80 shrink-0 border-r border-slate-200 bg-white flex flex-col max-h-80 md:max-h-none">
        <div className="p-3 border-b border-slate-200 flex gap-1 flex-wrap">
          {filters.map((s) => (
            <Link
              key={s}
              href={href({ source: s })}
              className={cx("rounded-md px-2.5 min-h-11 sm:min-h-8 inline-flex items-center gap-1 text-xs font-medium", s === source ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100")}
            >
              {FILTER_LABELS[s]}
              {s === "needs" && needsCount > 0 && (
                <span className="rounded-full bg-red-600 text-white px-1.5 text-[11px] leading-4">{needsCount}</span>
              )}
            </Link>
          ))}
        </div>
        <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
          {convs.length === 0 && source === "needs" && <p className="p-4 text-sm text-slate-500">Nobody is waiting for a reply.</p>}
          {convs.map((c) => (
            <Link key={c.id} href={href({ c: c.id })} className={cx("block px-4 py-3", c.id === selected?.id ? "bg-brand-50" : "hover:bg-slate-50")}>
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium truncate">{c.title}</span>
                <Badge tone={c.source === "widget" ? "brand" : c.source === "whatsapp" ? "green" : "slate"}>
                  {c.source === "widget" ? "Widget" : c.source === "whatsapp" ? "WhatsApp" : "Playground"}
                </Badge>
              </div>
              <p className="text-xs text-slate-600 truncate mt-0.5">{c.last_message}</p>
              <p className="text-xs text-slate-600 mt-0.5 flex items-center gap-1.5 flex-wrap">
                {fmtDate(c.updated_at)} · {c.message_count} messages
                {!!c.needs_reply && <Badge tone="red">Needs reply</Badge>}
                {!c.needs_reply && c.mode === "human" && <Badge tone="brand">Team</Badge>}
              </p>
            </Link>
          ))}
        </div>
      </aside>
      <section className="flex-1 overflow-y-auto bg-white p-4 sm:p-8">
        {selected ? (
          <div className="max-w-3xl mx-auto">
            <div className="mb-6">
              <h2 className="font-semibold">{selected.title}</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Started {fmtDate(selected.created_at)} · {selected.source === "widget"
                  ? `Visitor ${selected.visitor_id?.slice(0, 8)}`
                  : selected.source === "whatsapp"
                    ? `WhatsApp ${maskNumber(selected.visitor_id)}`
                    : "Dashboard playground"}
              </p>
            </div>
            {handoff ? (
              <LiveWhatsApp key={selected.id} conversationId={selected.id} initialMessages={messages} initialHandoff={handoff} color={a.brand_color} avatar={avatarSrc(a)} />
            ) : (
              <Transcript messages={messages} color={a.brand_color} avatar={avatarSrc(a)} />
            )}
          </div>
        ) : (
          <EmptyState icon={<Inbox size={30} />} title={source === "needs" ? "All caught up" : "No conversations yet"}>
            {source === "needs" ? "WhatsApp chats waiting for a person will appear here." : "Conversations from the embedded widget and the playground will appear here."}
          </EmptyState>
        )}
      </section>
    </div>
  );
}
