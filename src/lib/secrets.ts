import "server-only";
import crypto from "node:crypto";

/**
 * AES-256-GCM encryption for third-party credentials and audit payloads stored in the database.
 *
 * v2 (used when ENCRYPTION_KEYS is set): a keyring separate from AUTH_SECRET, so rotating the session
 * secret no longer wipes stored credentials, and keys can be rotated.
 *   ENCRYPTION_KEYS   JSON object of key id → 32-byte key in base64, e.g. {"k1":"…"}
 *   ENCRYPTION_KEY_ID id used for new values (default: the last key in ENCRYPTION_KEYS)
 * Format: v2.<kid>.<iv>.<tag>.<data>. Optional associated data (aad) binds a value to its row
 * (e.g. "connections:con_1:ast_9"), so a value copied into another tenant's row fails to decrypt.
 *
 * v1 (no keyring configured, and everything stored before v2): key derived from AUTH_SECRET.
 * Both formats are always readable.
 */

function v1Key() {
  const s = process.env.AUTH_SECRET || "filewell-dev-secret-do-not-use-in-production";
  return crypto.createHash("sha256").update(`filewell-secrets:${s}`).digest();
}

type Keyring = { keys: Map<string, Buffer>; current: string };
let cached: { raw: string; ring: Keyring | null } | null = null;

function keyring(): Keyring | null {
  const raw = `${process.env.ENCRYPTION_KEYS || ""}|${process.env.ENCRYPTION_KEY_ID || ""}`;
  if (cached?.raw === raw) return cached.ring;
  let ring: Keyring | null = null;
  if (process.env.ENCRYPTION_KEYS) {
    const parsed = JSON.parse(process.env.ENCRYPTION_KEYS) as Record<string, string>;
    const keys = new Map<string, Buffer>();
    for (const [kid, b64] of Object.entries(parsed)) {
      if (!/^[\w-]{1,16}$/.test(kid)) throw new Error(`ENCRYPTION_KEYS: bad key id "${kid}"`);
      const key = Buffer.from(b64, "base64");
      if (key.length !== 32) throw new Error(`ENCRYPTION_KEYS: key "${kid}" must be 32 bytes (base64)`);
      keys.set(kid, key);
    }
    const current = process.env.ENCRYPTION_KEY_ID || [...keys.keys()].at(-1);
    if (!current || !keys.has(current)) throw new Error("ENCRYPTION_KEY_ID doesn't match a key in ENCRYPTION_KEYS");
    ring = { keys, current };
  }
  cached = { raw, ring };
  return ring;
}

export function encrypt(plain: string, aad?: string): string {
  const ring = keyring();
  const iv = crypto.randomBytes(12);
  const key = ring ? ring.keys.get(ring.current)! : v1Key();
  const c = crypto.createCipheriv("aes-256-gcm", key, iv);
  if (ring && aad) c.setAAD(Buffer.from(aad, "utf8"));
  const data = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  const parts = [iv.toString("base64url"), c.getAuthTag().toString("base64url"), data.toString("base64url")];
  return ring ? ["v2", ring.current, ...parts].join(".") : ["v1", ...parts].join(".");
}

/** Plain text, or null if the value can't be decrypted (wrong key, tampered, or wrong aad). */
export function decrypt(token: string, aad?: string): string | null {
  try {
    const parts = token.split(".");
    let key: Buffer;
    let iv: string, tag: string, data: string;
    if (parts[0] === "v2") {
      const ring = keyring();
      const k = ring?.keys.get(parts[1]);
      if (!k) return null;
      key = k;
      [, , iv, tag, data] = parts;
    } else if (parts[0] === "v1") {
      key = v1Key();
      [, iv, tag, data] = parts;
    } else return null;
    const d = crypto.createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64url"));
    if (parts[0] === "v2" && aad) d.setAAD(Buffer.from(aad, "utf8"));
    d.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([d.update(Buffer.from(data, "base64url")), d.final()]).toString("utf8");
  } catch {
    return null;
  }
}

/** True when a stored value should be re-encrypted with the current key (v1, or an older v2 key). */
export function needsReencrypt(token: string): boolean {
  const ring = keyring();
  if (!ring) return false;
  const [v, kid] = token.split(".");
  return v !== "v2" || kid !== ring.current;
}
