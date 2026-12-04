import { ActionsOffNotice } from "@/components/ActionsOffNotice";
import { requireUser, getUserById } from "@/lib/auth";
import { requireAssistantPage } from "@/lib/access";
import { planFor } from "@/lib/plans";
import { googleConfigured } from "@/lib/google";
import { recordsSetup } from "@/lib/sheets-admin";
import { SheetsSetup } from "@/components/SheetsSetup";

export const dynamic = "force-dynamic";

export default async function RecordsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser();
  const { assistant: a } = requireAssistantPage(user, id, "manage");
  const canUse = planFor(getUserById(a.user_id)?.plan).agentic;
  return (
    <div className="p-4 sm:p-8 max-w-5xl w-full mx-auto">
      {a.mode !== "agentic" && (
        <ActionsOffNotice assistantId={id} what="Records work" />
      )}
      <SheetsSetup assistantId={id} initial={recordsSetup(id, user.id)} canUse={canUse} googleReady={googleConfigured()} />
    </div>
  );
}
