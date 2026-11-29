import Link from "next/link";
import { Bot, FileText, MessagesSquare } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { listAssistants } from "@/lib/assistants";
import { usageFor } from "@/lib/usage";
import { Card, EmptyState, Meter, PageHeader } from "@/components/ui";
import { NewAssistant } from "@/components/NewAssistant";

export const metadata = { title: "Assistants" };

export default async function Dashboard() {
  const user = await requireUser();
  const assistants = listAssistants(user.id);
  const usage = usageFor(user);
  return (
    <div className="p-4 sm:p-8 max-w-6xl mx-auto">
      <PageHeader title="Assistants" description="One assistant per client — each with its own knowledge base, persona and branding." actions={<NewAssistant />} />

      <div className="grid sm:grid-cols-3 gap-4 mb-8">
        <Card className="p-4"><Meter label="AI messages this month" value={usage.messages} max={usage.messageLimit} /></Card>
        <Card className="p-4"><Meter label="Assistants" value={usage.assistants} max={usage.assistantLimit} /></Card>
        <Card className="p-4"><Meter label="Knowledge sources" value={usage.documents} max={usage.documentLimit} /></Card>
      </div>

      {assistants.length === 0 ? (
        <EmptyState icon={<Bot size={36} />} title="Create your first assistant">
          <p>Add a client, upload their docs and you&apos;ll have a branded AI assistant ready to embed in minutes.</p>
          <div className="mt-4"><NewAssistant label="Create assistant" /></div>
        </EmptyState>
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {assistants.map((a) => (
            <Link key={a.id} href={`/app/a/${a.id}`} className="group">
              <Card className="p-5 h-full transition group-hover:shadow-md group-hover:border-slate-300">
                <div className="flex items-center gap-3">
                  {a.logo_url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={a.logo_url} alt="" className="h-10 w-10 rounded-lg object-cover" />
                  ) : (
                    <div className="h-10 w-10 rounded-lg text-white flex items-center justify-center font-semibold" style={{ background: a.brand_color }}>
                      {a.name[0]?.toUpperCase()}
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="font-semibold truncate group-hover:text-brand-700">{a.name}</div>
                    <div className="text-xs text-slate-500">{a.widget_enabled ? "Widget live" : "Widget off"}</div>
                  </div>
                </div>
                <p className="text-sm text-slate-500 mt-3 line-clamp-2">{a.system_prompt}</p>
                <div className="mt-4 flex gap-4 text-xs text-slate-500">
                  <span className="flex items-center gap-1"><FileText size={13} /> {a.doc_count} sources</span>
                  <span className="flex items-center gap-1"><MessagesSquare size={13} /> {a.conv_count} conversations</span>
                </div>
              </Card>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
