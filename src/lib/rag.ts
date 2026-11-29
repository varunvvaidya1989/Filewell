import "server-only";
import { db } from "./db";
import { embed, fromBlob, dot } from "./embeddings";

export type Source = { documentId: string; title: string; content: string; score: number };

type ChunkRow = { document_id: string; content: string; embedding: Buffer; title: string; embedder: string };

export async function retrieve(assistantId: string, query: string, k = 5): Promise<Source[]> {
  const rows = db()
    .prepare(
      "SELECT c.document_id, c.content, c.embedding, d.title, d.embedder FROM chunks c JOIN documents d ON d.id = c.document_id WHERE c.assistant_id = ?",
    )
    .all(assistantId) as ChunkRow[];
  if (!rows.length) return [];
  const { embedder, vectors } = await embed([query], "query");
  const q = vectors[0];
  const scored = rows
    .filter((r) => r.embedder === embedder)
    .map((r) => ({ documentId: r.document_id, title: r.title, content: r.content, score: dot(q, fromBlob(r.embedding)) }))
    .sort((a, b) => b.score - a.score);
  const minScore = embedder === "local" ? 0.05 : 0.2;
  return scored.filter((s) => s.score >= minScore).slice(0, k);
}

export function formatContext(sources: Source[]): string {
  if (!sources.length) return "";
  return sources
    .map((s, i) => `<source index="${i + 1}" title="${s.title.replace(/"/g, "'")}">\n${s.content}\n</source>`)
    .join("\n");
}
