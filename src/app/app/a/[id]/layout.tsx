import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { requireAssistantPage, tabsFor } from "@/lib/access";
import { needsReplyCount } from "@/lib/handoff";
import { AssistantTabs } from "@/components/AssistantTabs";
import { CharacterAvatar } from "@/components/CharacterAvatar";
import { personalityFor } from "@/lib/character";

export default async function AssistantLayout({ children, params }: { children: React.ReactNode; params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser();
  const { assistant: a, ctx } = requireAssistantPage(user, id);
  return (
    <div className="flex flex-col min-h-[calc(100vh-3.5rem)] lg:min-h-screen">
      <div className="border-b border-slate-200 bg-white px-4 sm:px-8 pt-5">
        <Link href="/app" className="inline-flex items-center gap-1 min-h-11 sm:min-h-6 text-xs text-slate-600 hover:text-slate-900">
          <ChevronLeft size={14} /> All assistants
        </Link>
        <div className="flex items-center gap-3 mt-2 mb-3">
          <CharacterAvatar seed={a.avatar_seed} color={a.brand_color} url={a.logo_url} size={44} online={!!a.widget_enabled} />
          <div className="min-w-0">
            <h1 className="text-xl font-semibold tracking-tight leading-tight">{a.name}</h1>
            <p className="text-xs text-slate-500">
              Played by <span className="font-medium text-slate-700">{a.character_name}</span> · {personalityFor(a.personality).label} {a.character_role}
            </p>
          </div>
        </div>
        <AssistantTabs id={a.id} allowed={tabsFor(ctx)} needsReply={tabsFor(ctx).inbox ? needsReplyCount(a.id) : 0} />
      </div>
      <div className="flex-1 flex flex-col min-h-0">{children}</div>
    </div>
  );
}
