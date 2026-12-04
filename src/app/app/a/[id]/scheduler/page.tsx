import { ActionsOffNotice } from "@/components/ActionsOffNotice";
import { requireUser, getUserById } from "@/lib/auth";
import { requireAssistantPage } from "@/lib/access";
import { planFor } from "@/lib/plans";
import { googleConfigured } from "@/lib/google";
import { schedulerSetup } from "@/lib/scheduler-admin";
import { SchedulerSetup } from "@/components/SchedulerSetup";

export const dynamic = "force-dynamic";

export default async function SchedulerPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser();
  const { assistant: a } = requireAssistantPage(user, id, "manage");
  const canBook = planFor(getUserById(a.user_id)?.plan).agentic;
  return (
    <div className="p-4 sm:p-8 max-w-5xl w-full mx-auto">
      {a.mode !== "agentic" && (
        <ActionsOffNotice assistantId={id} what="Online booking works" />
      )}
      <SchedulerSetup assistantId={id} initial={schedulerSetup(id)} canBook={canBook} googleReady={googleConfigured()} />
    </div>
  );
}
