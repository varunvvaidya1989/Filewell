import { requireUser, getUserById } from "@/lib/auth";
import { characterNamesTaken } from "@/lib/assistants";
import { requireAssistantPage } from "@/lib/access";
import { planFor } from "@/lib/plans";
import { db, type SavedPrompt } from "@/lib/db";
import { AssistantSettings } from "@/components/AssistantSettings";

export default async function SettingsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser();
  const { assistant: a } = requireAssistantPage(user, id, "manage");
  const prompts = db().prepare("SELECT id, title, content FROM prompts WHERE user_id = ? ORDER BY created_at DESC").all(user.id) as SavedPrompt[];
  const plan = planFor(getUserById(a.user_id)?.plan);
  return <AssistantSettings assistant={a} canWhiteLabel={plan.whiteLabel} prompts={prompts} takenNames={characterNamesTaken(a.user_id, a.id)} />;
}
