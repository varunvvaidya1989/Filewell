import "server-only";
import { db, now } from "./db";
import { newId } from "./ids";
import { embed, toBlob } from "./embeddings";

export const MAX_FILE_BYTES = 10 * 1024 * 1024;
const CHUNK_CHARS = 1200;
const CHUNK_OVERLAP = 200;

export function htmlToText(html: string): { title: string; text: string } {
  const title = (html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || "").trim();
  const text = html
    .replace(/<(script|style|noscript|svg|nav|footer|header|form)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|h[1-6]|li|tr|section|article)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n\n")
    .trim();
  return { title: decode(title), text };
}

const decode = (s: string) => s.replace(/&amp;/g, "&").replace(/&#39;/g, "'").replace(/&quot;/g, '"');

export async function extractFromFile(file: File): Promise<string> {
  const name = file.name.toLowerCase();
  const buf = new Uint8Array(await file.arrayBuffer());
  if (name.endsWith(".pdf") || file.type === "application/pdf") {
    const { extractText, getDocumentProxy } = await import("unpdf");
    const pdf = await getDocumentProxy(buf);
    const { text } = await extractText(pdf, { mergePages: true });
    return Array.isArray(text) ? text.join("\n\n") : text;
  }
  const raw = new TextDecoder().decode(buf);
  if (name.endsWith(".html") || name.endsWith(".htm")) return htmlToText(raw).text;
  if (/\.(txt|md|markdown|csv|json|tsv|log|xml|yaml|yml)$/.test(name) || file.type.startsWith("text/")) return raw;
  throw new Error("Unsupported file type. Upload PDF, TXT, MD, CSV, JSON or HTML.");
}

export async function fetchUrl(url: string): Promise<{ title: string; text: string }> {
  const u = new URL(url);
  if (!/^https?:$/.test(u.protocol)) throw new Error("Only http(s) URLs are supported");
  if (/^(localhost|127\.|10\.|192\.168\.|169\.254\.|0\.0\.0\.0|\[?::1)/.test(u.hostname)) throw new Error("Private addresses are not allowed");
  let res: Response;
  try {
    res = await fetch(u, {
      headers: { "User-Agent": "FilewellBot/1.0 (+knowledge-base ingestion)" },
      redirect: "follow",
      signal: AbortSignal.timeout(15000),
    });
  } catch {
    throw new Error(`Couldn't reach ${u.hostname}. Check the URL is public and try again.`);
  }
  if (!res.ok) throw new Error(`The page returned HTTP ${res.status}`);
  const type = res.headers.get("content-type") || "";
  const body = await res.text();
  if (type.includes("html")) {
    const r = htmlToText(body);
    return { title: r.title || u.hostname + u.pathname, text: r.text };
  }
  return { title: u.hostname + u.pathname, text: body };
}

export function chunkText(text: string): string[] {
  const clean = text.replace(/\r/g, "").replace(/\n{3,}/g, "\n\n").trim();
  if (!clean) return [];
  const paras = clean.split(/\n\n/);
  const chunks: string[] = [];
  let cur = "";
  const push = () => {
    if (cur.trim()) chunks.push(cur.trim());
  };
  for (const p of paras) {
    if (p.length > CHUNK_CHARS) {
      push();
      cur = "";
      for (let i = 0; i < p.length; i += CHUNK_CHARS - CHUNK_OVERLAP) chunks.push(p.slice(i, i + CHUNK_CHARS).trim());
      continue;
    }
    if ((cur + "\n\n" + p).length > CHUNK_CHARS) {
      push();
      cur = cur.slice(-CHUNK_OVERLAP) + "\n\n" + p;
    } else cur = cur ? cur + "\n\n" + p : p;
  }
  push();
  return chunks.filter((c) => c.length > 20);
}

export async function addDocument(opts: {
  assistantId: string;
  title: string;
  sourceType: "file" | "url" | "text";
  source: string;
  text: string;
  /** The user adding it (owner or client), shown on the Knowledge tab. */
  addedBy?: string | null;
}) {
  const id = newId("doc");
  const chunks = chunkText(opts.text);
  if (!chunks.length) throw new Error("No readable text found in this source.");
  const { embedder, vectors } = await embed(chunks.map((c) => `${opts.title}\n${c}`));
  const conn = db();
  const insertDoc = conn.prepare(
    "INSERT INTO documents (id, assistant_id, title, source_type, source, status, chars, chunk_count, embedder, added_by, created_at) VALUES (?, ?, ?, ?, ?, 'ready', ?, ?, ?, ?, ?)",
  );
  const insertChunk = conn.prepare("INSERT INTO chunks (document_id, assistant_id, idx, content, embedding) VALUES (?, ?, ?, ?, ?)");
  conn.transaction(() => {
    insertDoc.run(id, opts.assistantId, opts.title.slice(0, 200), opts.sourceType, opts.source.slice(0, 1000), opts.text.length, chunks.length, embedder, opts.addedBy ?? null, now());
    chunks.forEach((c, i) => insertChunk.run(id, opts.assistantId, i, c, toBlob(vectors[i])));
  })();
  return id;
}
