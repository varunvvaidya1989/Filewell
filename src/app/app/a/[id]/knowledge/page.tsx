import { requireUser } from "@/lib/auth";
import { requireAssistantPage } from "@/lib/access";
import { db } from "@/lib/db";
import { activeEmbedder } from "@/lib/embeddings";
import { KnowledgeManager } from "@/components/KnowledgeManager";
import { BusinessDetails } from "@/components/BusinessDetails";
import { parseBusiness } from "@/lib/business";

export default async function KnowledgePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser();
  const { assistant: a } = requireAssistantPage(user, id, "knowledge");
  const docs = db().prepare(`SELECT d.*, COALESCE(NULLIF(u.name, ''), u.email) AS added_by_name FROM documents d LEFT JOIN users u ON u.id = d.added_by
       WHERE d.assistant_id = ? ORDER BY d.created_at DESC`).all(id) as never[];
  return (
    <KnowledgeManager
      assistantId={id}
      initialDocs={docs}
      embedder={activeEmbedder()}
      details={<BusinessDetails assistantId={id} initial={parseBusiness(a.business_profile)} characterName={a.character_name} />}
    />
  );
}
