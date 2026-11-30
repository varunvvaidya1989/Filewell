import "server-only";
import { db } from "./db";
import { activeEmbedder, embed, fromBlob, dot, minScore, toBlob } from "./embeddings";

export type Source = { documentId: string; title: string; content: string; score: number };

type ChunkRow = { document_id: string; content: string; embedding: Buffer; title: string; embedder: string };

// One re-index per assistant at a time, so concurrent chats don't embed the same chunks twice.
const reindexing = new Map<string, Promise<void>>();

/**
 * Re-embeds this assistant's documents that were indexed with a different embedder
 * (e.g. built-in lexical before AI_GATEWAY_API_KEY was set, or an older embedding model).
 */
async function reindexStale(assistantId: string): Promise<void> {
  const embedder = activeEmbedder();
  const conn = db();
  const stale = conn
    .prepare("SELECT id, title FROM documents WHERE assistant_id = ? AND embedder != ?")
    .all(assistantId, embedder) as { id: string; title: string }[];
  if (!stale.length) return;
  const update = conn.prepare("UPDATE chunks SET embedding = ? WHERE id = ?");
  const markDoc = conn.prepare("UPDATE documents SET embedder = ? WHERE id = ?");
  for (const doc of stale) {
    const chunks = conn.prepare("SELECT id, content FROM chunks WHERE document_id = ? ORDER BY idx").all(doc.id) as {
      id: number;
      content: string;
    }[];
    const { vectors } = await embed(chunks.map((c) => `${doc.title}\n${c.content}`));
    conn.transaction(() => {
      chunks.forEach((c, i) => update.run(toBlob(vectors[i]), c.id));
      markDoc.run(embedder, doc.id);
    })();
  }
  console.log(`[rag] re-indexed ${stale.length} document(s) for ${assistantId} with ${embedder}`);
}

function ensureIndexed(assistantId: string): Promise<void> {
  let p = reindexing.get(assistantId);
  if (!p) {
    p = reindexStale(assistantId).finally(() => reindexing.delete(assistantId));
    reindexing.set(assistantId, p);
  }
  return p;
}

export async function retrieve(assistantId: string, query: string, k = 5): Promise<Source[]> {
  await ensureIndexed(assistantId);
  const rows = db()
    .prepare(
      "SELECT c.document_id, c.content, c.embedding, d.title, d.embedder FROM chunks c JOIN documents d ON d.id = c.document_id WHERE c.assistant_id = ?",
    )
    .all(assistantId) as ChunkRow[];
  if (!rows.length) return [];
  const { embedder, vectors } = await embed([query]);
  const q = vectors[0];
  const threshold = minScore(embedder);
  return rows
    .filter((r) => r.embedder === embedder)
    .map((r) => ({ documentId: r.document_id, title: r.title, content: r.content, score: dot(q, fromBlob(r.embedding)) }))
    .filter((s) => s.score >= threshold)
    .sort((a, b) => b.score - a.score)
    .slice(0, k);
}

export function formatContext(sources: Source[]): string {
  if (!sources.length) return "";
  return sources
    .map((s, i) => `<source index="${i + 1}" title="${s.title.replace(/"/g, "'")}">\n${s.content}\n</source>`)
    .join("\n");
}
