import Link from "next/link";
import { Bot, FileText, MessagesSquare } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { listAssistantsFor, type AssistantListItem } from "@/lib/clients";
import { usageFor } from "@/lib/usage";
import { Card, EmptyState, Meter, PageHeader } from "@/components/ui";
import { NewAssistant } from "@/components/NewAssistant";
import { CharacterAvatar } from "@/components/CharacterAvatar";

export const metadata = { title: "Assistants" };

function AssistantGrid({ assistants }: { assistants: AssistantListItem[] }) {
  return (
    <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
      {assistants.map((a) => (
        <Link key={a.id} href={`/app/a/${a.id}${a.shared && !a.permissions.includes("knowledge") && !a.permissions.includes("manage") ? "/conversations" : ""}`} className="group">
          <Card className="p-5 h-full transition group-hover:shadow-md group-hover:border-slate-300">
            <div className="flex items-center gap-3">
              <CharacterAvatar seed={a.avatar_seed} color={a.brand_color} url={a.logo_url} size={48} online={!!a.widget_enabled} />
              <div className="min-w-0">
                <div className="font-semibold truncate group-hover:text-brand-700">{a.name}</div>
                <div className="text-xs text-slate-500 truncate">
                  <span className="font-medium text-slate-700">{a.character_name}</span> · {a.widget_enabled ? "widget live" : "widget off"}
                </div>
              </div>
            </div>
            {a.shared ? (
              <p className="text-sm text-slate-500 mt-3">
                Managed by <span className="font-medium text-slate-700">{a.owner_name}</span>
              </p>
            ) : (
              <p className="text-sm text-slate-500 mt-3 line-clamp-2">{a.system_prompt}</p>
            )}
            <div className="mt-4 flex gap-4 text-xs text-slate-500">
              <span className="flex items-center gap-1"><FileText size={13} /> {a.doc_count} sources</span>
              <span className="flex items-center gap-1"><MessagesSquare size={13} /> {a.conv_count} conversations</span>
            </div>
          </Card>
        </Link>
      ))}
    </div>
  );
}

export default async function Dashboard() {
  const user = await requireUser();
  const all = listAssistantsFor(user);
  const owned = all.filter((a) => !a.shared);
  const shared = all.filter((a) => a.shared);

  if (user.account_type === "client") {
    return (
      <div className="p-4 sm:p-8 max-w-6xl mx-auto">
        <PageHeader title="Your assistants" description="Keep their knowledge up to date and see what your customers are asking." />
        {shared.length === 0 ? (
          <EmptyState icon={<Bot size={36} />} title="No assistants shared with you">
            <p>Your access may have been removed. Ask the agency that manages your assistant for a new invite.</p>
          </EmptyState>
        ) : (
          <AssistantGrid assistants={shared} />
        )}
      </div>
    );
  }

  const usage = usageFor(user);
  return (
    <div className="p-4 sm:p-8 max-w-6xl mx-auto">
      <PageHeader title="Assistants" description="One assistant per client — each with its own knowledge base, persona and branding." actions={<NewAssistant />} />

      <div className="grid sm:grid-cols-3 gap-4 mb-8">
        <Card className="p-4"><Meter label="AI messages this month" value={usage.messages} max={usage.messageLimit} /></Card>
        <Card className="p-4"><Meter label="Assistants" value={usage.assistants} max={usage.assistantLimit} /></Card>
        <Card className="p-4"><Meter label="Knowledge sources" value={usage.documents} max={usage.documentLimit} /></Card>
      </div>

      {owned.length === 0 ? (
        <EmptyState icon={<Bot size={36} />} title="Create your first assistant">
          <p>Add a client, upload their docs and you&apos;ll have a branded AI assistant ready to embed in minutes.</p>
          <div className="mt-4"><NewAssistant label="Create assistant" /></div>
        </EmptyState>
      ) : (
        <AssistantGrid assistants={owned} />
      )}

      {shared.length > 0 && (
        <section className="mt-10">
          <h2 className="text-sm font-semibold text-slate-700 mb-3">Shared with you</h2>
          <AssistantGrid assistants={shared} />
        </section>
      )}
    </div>
  );
}
