import { requireUser, getUserById } from "@/lib/auth";
import { requireAssistantPage } from "@/lib/access";
import { planFor } from "@/lib/plans";
import { AgentSettings } from "@/components/AgentSettings";

export const dynamic = "force-dynamic";

/** Actions → Mode & playbook: whether the assistant can take actions, and the rules it follows. */
export default async function ActionsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser();
  const { assistant: a } = requireAssistantPage(user, id, "manage");
  const plan = planFor(getUserById(a.user_id)?.plan);
  return (
    <div className="p-4 sm:p-8 max-w-4xl w-full mx-auto">
      <AgentSettings assistant={a} canAgentic={plan.agentic} canAdvanced={plan.advancedModel} />
    </div>
  );
}
