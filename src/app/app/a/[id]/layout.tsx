import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { getOwnedAssistant } from "@/lib/assistants";
import { AssistantTabs } from "@/components/AssistantTabs";

export default async function AssistantLayout({ children, params }: { children: React.ReactNode; params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser();
  const a = getOwnedAssistant(user, id);
  if (!a) notFound();
  return (
    <div className="flex flex-col min-h-[calc(100vh-3.5rem)] lg:min-h-screen">
      <div className="border-b border-slate-200 bg-white px-4 sm:px-8 pt-5">
        <Link href="/app" className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-800">
          <ChevronLeft size={14} /> All assistants
        </Link>
        <div className="flex items-center gap-3 mt-2 mb-3">
          <div className="h-9 w-9 rounded-lg text-white flex items-center justify-center font-semibold" style={{ background: a.brand_color }}>
            {a.name[0]?.toUpperCase()}
          </div>
          <h1 className="text-xl font-semibold tracking-tight">{a.name}</h1>
        </div>
        <AssistantTabs id={a.id} />
      </div>
      <div className="flex-1 flex flex-col min-h-0">{children}</div>
    </div>
  );
}
