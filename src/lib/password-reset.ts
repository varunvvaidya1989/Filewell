import "server-only";
import crypto from "node:crypto";
import { db, now, type User } from "./db";
import { newId } from "./ids";
import { hashPassword } from "./auth";
import { HttpError } from "./api";

/**
 * Password reset links, created by someone else and sent by hand (there's no email yet):
 * an agency for one of its client accounts, or the operator with `npm run reset-link`.
 * Single use, 24 hours, and only a hash of the token is stored.
 */

export const RESET_TTL_MS = 24 * 60 * 60 * 1000;

type ResetRow = { id: string; user_id: string; token_hash: string; created_at: number; expires_at: number; used_at: number | null };
export type ResetStatus = "valid" | "expired" | "used";

const hashToken = (token: string) => crypto.createHash("sha256").update(token).digest("hex");

/** Creates a reset link for a user and cancels any earlier unused ones. */
export function createResetLink(userId: string, createdBy: string | null, appUrl: string): { url: string; expiresAt: number } {
  const token = crypto.randomBytes(32).toString("base64url");
  const t = now();
  const expiresAt = t + RESET_TTL_MS;
  const conn = db();
  conn.transaction(() => {
    conn.prepare("UPDATE password_resets SET used_at = ? WHERE user_id = ? AND used_at IS NULL").run(t, userId);
    conn
      .prepare("INSERT INTO password_resets (id, user_id, token_hash, created_by, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)")
      .run(newId("rst"), userId, hashToken(token), createdBy, t, expiresAt);
  })();
  return { url: `${appUrl}/reset/${token}`, expiresAt };
}

function rowByToken(token: string): ResetRow | undefined {
  if (!token || token.length > 200) return undefined;
  return db().prepare("SELECT * FROM password_resets WHERE token_hash = ?").get(hashToken(token)) as ResetRow | undefined;
}

const statusOf = (r: ResetRow): ResetStatus => (r.used_at ? "used" : r.expires_at <= now() ? "expired" : "valid");

/** What the reset page shows. Null for unknown tokens. */
export function viewReset(token: string): { status: ResetStatus; email: string } | null {
  const r = rowByToken(token);
  if (!r) return null;
  const u = db().prepare("SELECT email FROM users WHERE id = ?").get(r.user_id) as { email: string } | undefined;
  if (!u) return null;
  return { status: statusOf(r), email: u.email };
}

/**
 * Sets the new password and marks the link used. Sessions issued before now stop working
 * (see sessionStillValid). Returns the user id so the caller can start a fresh session.
 */
export async function redeemResetLink(token: string, password: string): Promise<string> {
  const r = rowByToken(token);
  if (!r) throw new HttpError(404, "This reset link isn't valid.");
  const status = statusOf(r);
  if (status === "used") throw new HttpError(410, "This reset link has already been used. Ask for a new one.");
  if (status === "expired") throw new HttpError(410, "This reset link has expired. Ask for a new one.");
  const hash = await hashPassword(password);
  const conn = db();
  conn.transaction(() => {
    // Guarded so a second, concurrent use of the same link changes nothing.
    const marked = conn.prepare("UPDATE password_resets SET used_at = ? WHERE id = ? AND used_at IS NULL").run(now(), r.id);
    if (!marked.changes) throw new HttpError(410, "This reset link has already been used. Ask for a new one.");
    conn.prepare("UPDATE users SET password_hash = ?, password_changed_at = ? WHERE id = ?").run(hash, now(), r.user_id);
  })();
  return r.user_id;
}

/**
 * An agency resets the password of one of its own client accounts. Agencies can't reset
 * owner accounts (even ones they've shared an assistant with), only accounts created as clients.
 */
export function createClientResetLink(owner: User, clientId: string, appUrl: string) {
  if (owner.account_type === "client") throw new HttpError(403, "Only the account owner can reset client passwords.");
  const client = db()
    .prepare(
      `SELECT u.id FROM users u WHERE u.id = ? AND u.account_type = 'client' AND EXISTS (
         SELECT 1 FROM assistant_access x JOIN assistants a ON a.id = x.assistant_id
         WHERE x.user_id = u.id AND a.user_id = ? AND x.permissions != '')`,
    )
    .get(clientId, owner.id) as { id: string } | undefined;
  if (!client) throw new HttpError(404, "Client not found.");
  return createResetLink(client.id, owner.id, appUrl);
}
