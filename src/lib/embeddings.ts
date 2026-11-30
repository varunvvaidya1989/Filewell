import "server-only";
import { embedMany } from "ai";

/**
 * Pluggable embeddings.
 * - With AI_GATEWAY_API_KEY: dense embeddings through Vercel AI Gateway
 *   (AI_GATEWAY_EMBEDDING_MODEL, default openai/text-embedding-3-small).
 * - Without: a local "hashed lexical" embedding (unigrams + bigrams, sublinear TF,
 *   hashed into 1024 dims). Zero setup, works offline, decent for small KBs.
 * Each document records which embedder produced its chunks so mixed indexes are never
 * compared; retrieval re-embeds stale chunks when the embedder changes (see rag.ts).
 */

export type EmbedderId = string;
const LOCAL_DIM = 1024;

const gatewayModel = () => process.env.AI_GATEWAY_EMBEDDING_MODEL || "openai/text-embedding-3-small";

export function activeEmbedder(): EmbedderId {
  return process.env.AI_GATEWAY_API_KEY ? `gateway:${gatewayModel()}` : "local";
}

/** Minimum similarity for a chunk to count as relevant. Scales differ per embedder. */
export function minScore(embedder: EmbedderId): number {
  if (embedder === "local") return 0.05;
  const v = Number(process.env.AI_GATEWAY_EMBEDDING_MIN_SCORE);
  return Number.isFinite(v) && v > 0 ? v : 0.2;
}

const STOP = new Set(
  "a an the and or but if of to in on for with at by from is are was were be been it this that as not no do does did have has had i you we they he she them our your their my me us so than then there here what which who whom how when where why can could will would should may might just also into about over out up".split(
    " ",
  ),
);

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter((t) => t.length > 1 && !STOP.has(t))
    .map((t) => (t.length > 4 && t.endsWith("s") ? t.slice(0, -1) : t));
}

function fnv1a(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function localEmbed(text: string): Float32Array {
  const v = new Float32Array(LOCAL_DIM);
  const toks = tokenize(text);
  const counts = new Map<string, number>();
  for (let i = 0; i < toks.length; i++) {
    counts.set(toks[i], (counts.get(toks[i]) || 0) + 1);
    if (i + 1 < toks.length) {
      const bg = `${toks[i]}_${toks[i + 1]}`;
      counts.set(bg, (counts.get(bg) || 0) + 0.5);
    }
  }
  for (const [term, c] of counts) {
    const h = fnv1a(term);
    const sign = h & 1 ? 1 : -1;
    v[h % LOCAL_DIM] += sign * (1 + Math.log(c));
  }
  return normalize(v);
}

function normalize(v: Float32Array): Float32Array {
  let n = 0;
  for (const x of v) n += x * x;
  n = Math.sqrt(n) || 1;
  for (let i = 0; i < v.length; i++) v[i] /= n;
  return v;
}

async function gatewayEmbed(texts: string[]): Promise<Float32Array[]> {
  // embedMany splits large inputs into batches the model accepts.
  const { embeddings } = await embedMany({ model: gatewayModel(), values: texts, maxParallelCalls: 4 });
  return embeddings.map((e) => normalize(Float32Array.from(e)));
}

export async function embed(texts: string[]): Promise<{ embedder: EmbedderId; vectors: Float32Array[] }> {
  const embedder = activeEmbedder();
  if (embedder === "local") return { embedder, vectors: texts.map(localEmbed) };
  return { embedder, vectors: await gatewayEmbed(texts) };
}

export function toBlob(v: Float32Array): Buffer {
  return Buffer.from(v.buffer, v.byteOffset, v.byteLength);
}

export function fromBlob(b: Buffer): Float32Array {
  const copy = new Uint8Array(b.byteLength);
  copy.set(b);
  return new Float32Array(copy.buffer);
}

export function dot(a: Float32Array, b: Float32Array): number {
  if (a.length !== b.length) return 0;
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}
