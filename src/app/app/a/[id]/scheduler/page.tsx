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
        <p className="mb-4 rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 text-sm text-amber-900">
          Booking works when Actions are on. Turn them on in Persona &amp; brand → Actions.
        </p>
      )}
      <SchedulerSetup assistantId={id} initial={schedulerSetup(id)} canBook={canBook} googleReady={googleConfigured()} />
    </div>
  );
}
