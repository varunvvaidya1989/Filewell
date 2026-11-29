import "server-only";
import crypto from "node:crypto";

/**
 * AES-256-GCM encryption for third-party credentials stored in the database
 * (e.g. WhatsApp access tokens). The key is derived from AUTH_SECRET, so rotating
 * AUTH_SECRET makes stored credentials unreadable — they must be re-entered.
 */
function key() {
  const s = process.env.AUTH_SECRET || "filewell-dev-secret-do-not-use-in-production";
  return crypto.createHash("sha256").update(`filewell-secrets:${s}`).digest();
}

export function encrypt(plain: string): string {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return ["v1", iv.toString("base64url"), c.getAuthTag().toString("base64url"), data.toString("base64url")].join(".");
}

export function decrypt(token: string): string | null {
  try {
    const [v, iv, tag, data] = token.split(".");
    if (v !== "v1") return null;
    const d = crypto.createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64url"));
    d.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([d.update(Buffer.from(data, "base64url")), d.final()]).toString("utf8");
  } catch {
    return null;
  }
}
