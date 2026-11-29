import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { getOwnedAssistant } from "@/lib/assistants";
import { db } from "@/lib/db";
import { activeEmbedder } from "@/lib/embeddings";
import { KnowledgeManager } from "@/components/KnowledgeManager";

export default async function KnowledgePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser();
  const a = getOwnedAssistant(user, id);
  if (!a) notFound();
  const docs = db().prepare("SELECT * FROM documents WHERE assistant_id = ? ORDER BY created_at DESC").all(id) as never[];
  return <KnowledgeManager assistantId={id} initialDocs={docs} embedder={activeEmbedder()} />;
}
