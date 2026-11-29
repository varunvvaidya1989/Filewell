import { requireUser } from "@/lib/auth";
import { db, type SavedPrompt } from "@/lib/db";
import { PromptLibrary } from "@/components/PromptLibrary";

export const metadata = { title: "Saved prompts" };

export default async function PromptsPage() {
  const user = await requireUser();
  const prompts = db().prepare("SELECT * FROM prompts WHERE user_id = ? ORDER BY created_at DESC").all(user.id) as SavedPrompt[];
  return <PromptLibrary initial={prompts} />;
}
