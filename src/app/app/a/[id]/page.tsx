import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { getOwnedAssistant } from "@/lib/assistants";
import { db, type SavedPrompt } from "@/lib/db";
import { ChatWorkspace } from "@/components/ChatWorkspace";
import { avatarSrc } from "@/components/CharacterAvatar";

export default async function ChatPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser();
  const a = getOwnedAssistant(user, id);
  if (!a) notFound();
  const prompts = db().prepare("SELECT id, title, content FROM prompts WHERE user_id = ? ORDER BY created_at DESC").all(user.id) as SavedPrompt[];
  return <ChatWorkspace assistantId={a.id} welcome={a.welcome_message} brandColor={a.brand_color} prompts={prompts}
      character={{ name: a.character_name, avatar: avatarSrc(a) }}
    />;
}
