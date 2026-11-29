import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { characterNamesTaken, getOwnedAssistant } from "@/lib/assistants";
import { planFor } from "@/lib/plans";
import { db, type SavedPrompt } from "@/lib/db";
import { AssistantSettings } from "@/components/AssistantSettings";

export default async function SettingsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser();
  const a = getOwnedAssistant(user, id);
  if (!a) notFound();
  const prompts = db().prepare("SELECT id, title, content FROM prompts WHERE user_id = ? ORDER BY created_at DESC").all(user.id) as SavedPrompt[];
  return <AssistantSettings assistant={a} canWhiteLabel={planFor(user.plan).whiteLabel} prompts={prompts} takenNames={characterNamesTaken(a.user_id, a.id)} />;
}
