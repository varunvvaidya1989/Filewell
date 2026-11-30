/**
 * Splits a document into passages for search.
 *
 * Passages follow the document's structure: they don't mix sections, each one starts with the
 * section heading it belongs to, tables are kept whole where possible (long tables are split
 * by rows with the header repeated), long paragraphs are split at sentence ends, and CSV rows
 * are grouped under their column header. Nothing is cut mid-word.
 *
 * Bump CHUNKER_VERSION whenever the output changes: documents whose original text is stored
 * are re-split automatically (see rag.ts).
 */

export const CHUNKER_VERSION = 2;
export const CHUNK_CHARS = 1200;

type Block = { kind: "heading"; level: number; text: string } | { kind: "table"; lines: string[] } | { kind: "text"; text: string };

const isTableLine = (l: string) => /^\s*\|/.test(l);
const isSeparatorRow = (l: string) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(l);

function toBlocks(text: string): Block[] {
  const lines = text.replace(/\r/g, "").split("\n");
  const blocks: Block[] = [];
  let buf: string[] = [];
  const flush = () => {
    const t = buf.join("\n").trim();
    if (t) blocks.push({ kind: "text", text: t });
    buf = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const heading = line.match(/^(#{1,6})\s+(.+?)\s*#*\s*$/);
    if (heading) {
      flush();
      blocks.push({ kind: "heading", level: heading[1].length, text: heading[2] });
    } else if (isTableLine(line)) {
      flush();
      const rows: string[] = [];
      while (i < lines.length && isTableLine(lines[i])) rows.push(lines[i++].trimEnd());
      i--;
      blocks.push({ kind: "table", lines: rows });
    } else if (!line.trim()) {
      flush();
    } else buf.push(line);
  }
  flush();
  return blocks;
}

/** Splits rows into groups that fit, repeating the header in each group. */
function splitRows(header: string[], rows: string[], limit: number): string[] {
  const head = header.join("\n");
  const pieces: string[] = [];
  let cur: string[] = [];
  let len = head.length;
  for (const row of rows) {
    if (cur.length && len + row.length + 1 > limit) {
      pieces.push([head, ...cur].join("\n"));
      cur = [];
      len = head.length;
    }
    cur.push(row.length > limit ? row.slice(0, limit) : row);
    len += row.length + 1;
  }
  if (cur.length) pieces.push([head, ...cur].join("\n"));
  return pieces.length ? pieces : [head];
}

function splitTable(lines: string[], limit: number): string[] {
  const joined = lines.join("\n");
  if (joined.length <= limit) return [joined];
  const headerLen = lines.length > 1 && isSeparatorRow(lines[1]) ? 2 : 1;
  return splitRows(lines.slice(0, headerLen), lines.slice(headerLen), limit);
}

/** Splits long prose at sentence ends (English and Indian-language full stops), then at spaces. */
function splitText(text: string, limit: number): string[] {
  if (text.length <= limit) return [text];
  const sentences = text.split(/(?<=[.!?।॥])\s+/);
  const pieces: string[] = [];
  let cur = "";
  for (let s of sentences) {
    while (s.length > limit) {
      const cut = s.lastIndexOf(" ", limit) > limit / 2 ? s.lastIndexOf(" ", limit) : limit;
      if (cur) {
        pieces.push(cur);
        cur = "";
      }
      pieces.push(s.slice(0, cut).trim());
      s = s.slice(cut).trim();
    }
    if (cur && cur.length + s.length + 1 > limit) {
      pieces.push(cur);
      cur = s;
    } else cur = cur ? `${cur} ${s}` : s;
  }
  if (cur) pieces.push(cur);
  return pieces;
}

export function chunkText(text: string, opts: { csv?: boolean; limit?: number } = {}): string[] {
  const limit = opts.limit ?? CHUNK_CHARS;
  const clean = text.replace(/\r/g, "").trim();
  if (!clean) return [];

  if (opts.csv) {
    const lines = clean.split("\n").filter((l) => l.trim());
    return splitRows(lines.slice(0, 1), lines.slice(1), limit).filter((c) => c.length > 20);
  }

  const chunks: string[] = [];
  const headings: string[] = []; // headings[level-1] = text
  let cur: string[] = [];
  let len = 0;
  let hasContent = false;

  // The section a passage belongs to, e.g. "Our clinics" or "Pricing > Orthodontics".
  const context = () => headings.filter(Boolean).join(" > ");
  const flush = () => {
    if (hasContent) chunks.push(cur.join("\n\n").trim());
    cur = [];
    len = 0;
    hasContent = false;
  };
  const add = (piece: string) => {
    if (hasContent && len + piece.length + 2 > limit) flush();
    if (!cur.length && context()) {
      cur.push(`## ${context()}`);
      len = context().length + 3;
    }
    cur.push(piece);
    len += piece.length + 2;
    hasContent = true;
  };

  for (const b of toBlocks(clean)) {
    if (b.kind === "heading") {
      // A new section starts a new passage, so sections aren't mixed.
      flush();
      headings.length = b.level - 1;
      headings[b.level - 1] = b.text;
    } else if (b.kind === "table") {
      const pieces = splitTable(b.lines, limit - context().length - 4);
      if (pieces.length > 1) flush();
      for (const p of pieces) {
        add(p);
        if (pieces.length > 1) flush();
      }
    } else {
      for (const p of splitText(b.text, limit - context().length - 4)) add(p);
    }
  }
  flush();
  return chunks.filter((c) => c.length > 20);
}
