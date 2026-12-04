import "server-only";
import crypto from "node:crypto";
import { db, now } from "@/lib/db";

/**
 * Company logos for the widget. Owners upload one (or it's imported from their website); it is stored
 * in brand_logos and served from /api/widget/[key]/logo. Every logo is checked by its bytes, not its
 * claimed type, and SVGs that could run code are refused (they're also served with a locked-down CSP).
 */

export const LOGO_MAX_BYTES = 256 * 1024;
export const LOGO_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif", "image/svg+xml", "image/x-icon"] as const;
export type LogoType = (typeof LOGO_TYPES)[number];

export class LogoError extends Error {
  name = "LogoError";
}

/** The image type from the file's first bytes, or null if it isn't one we accept. */
export function sniffImage(bytes: Buffer): LogoType | null {
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length >= 6 && /^GIF8[79]a$/.test(bytes.subarray(0, 6).toString("latin1"))) return "image/gif";
  if (bytes.length >= 12 && bytes.subarray(0, 4).toString("latin1") === "RIFF" && bytes.subarray(8, 12).toString("latin1") === "WEBP") return "image/webp";
  if (bytes.length >= 4 && bytes[0] === 0 && bytes[1] === 0 && bytes[2] === 1 && bytes[3] === 0) return "image/x-icon";
  const head = bytes.subarray(0, 1024).toString("utf8").replace(/^﻿/, "").trimStart();
  if (/^(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*(<!DOCTYPE svg[^>]*>\s*)?<svg[\s>]/i.test(head)) return "image/svg+xml";
  return null;
}

/** SVG features that can run code or load other content. */
const SVG_UNSAFE = /<script|<foreignObject|<iframe|<embed|<object|javascript:|\bon[a-z]+\s*=|<!ENTITY|<use[^>]+href\s*=\s*["']\s*(https?:|\/\/)/i;

/** Checks image bytes and returns their type. */
export function checkLogo(bytes: Buffer): LogoType {
  if (!bytes.length) throw new LogoError("The logo file is empty.");
  if (bytes.length > LOGO_MAX_BYTES) throw new LogoError(`The logo is too large. Use an image under ${LOGO_MAX_BYTES / 1024} KB.`);
  const type = sniffImage(bytes);
  if (!type) throw new LogoError("That file isn't a supported image. Use PNG, JPG, WebP, SVG, GIF or ICO.");
  if (type === "image/svg+xml" && SVG_UNSAFE.test(bytes.toString("utf8"))) throw new LogoError("That SVG contains scripts or external content. Export it again as a plain SVG, or use a PNG.");
  return type;
}

/** Reads a `data:image/...;base64,...` URI (from an upload or an import) into checked bytes. */
export function logoFromDataUri(uri: string): { type: LogoType; bytes: Buffer } {
  const m = /^data:([\w.+-]+\/[\w.+-]+);base64,([A-Za-z0-9+/=\s]+)$/.exec(uri.trim());
  if (!m) throw new LogoError("The logo must be an uploaded image.");
  if (m[2].length > Math.ceil((LOGO_MAX_BYTES * 4) / 3) + 8) throw new LogoError(`The logo is too large. Use an image under ${LOGO_MAX_BYTES / 1024} KB.`);
  const bytes = Buffer.from(m[2], "base64");
  return { type: checkLogo(bytes), bytes };
}

export const toDataUri = (type: string, bytes: Buffer) => `data:${type};base64,${bytes.toString("base64")}`;

/** Saves (or with null, removes) an assistant's logo. Returns the new hash, or "" when removed. */
export function saveLogo(assistantId: string, logo: { type: LogoType; bytes: Buffer } | null): string {
  if (!logo) {
    db().prepare("DELETE FROM brand_logos WHERE assistant_id = ?").run(assistantId);
    return "";
  }
  const hash = crypto.createHash("sha256").update(logo.bytes).digest("hex").slice(0, 16);
  db()
    .prepare(
      `INSERT INTO brand_logos (assistant_id, mime, data, hash, created_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(assistant_id) DO UPDATE SET mime = excluded.mime, data = excluded.data, hash = excluded.hash, created_at = excluded.created_at`,
    )
    .run(assistantId, logo.type, logo.bytes, hash, now());
  return hash;
}

export function getLogo(assistantId: string): { mime: string; data: Buffer; hash: string } | undefined {
  return db().prepare("SELECT mime, data, hash FROM brand_logos WHERE assistant_id = ?").get(assistantId) as { mime: string; data: Buffer; hash: string } | undefined;
}

/** Public URL of an assistant's logo (changes when the logo does), or null. */
export const logoUrl = (publicKey: string, hash: string) => (hash ? `/api/widget/${encodeURIComponent(publicKey)}/logo?v=${hash}` : null);
