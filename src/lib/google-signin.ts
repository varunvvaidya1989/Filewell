import "server-only";
import crypto from "node:crypto";
import { db, now, type Connection } from "@/lib/db";
import { newId } from "@/lib/ids";
import { decrypt, encrypt } from "@/lib/secrets";
import { emailFromIdToken, exchangeCode, googleAuthUrl, pkcePair, type GooglePurpose } from "@/lib/google";
import { saveGoogleConnection } from "@/lib/connections";
import { enqueue } from "@/lib/jobs/queue";

/**
 * Google sign-in for one assistant, started by its owner (or a teammate with `manage`) or by a client
 * through a connect link. The `state` is a single-use row that holds the PKCE verifier (encrypted) and
 * says which assistant the account is for, so the callback never trusts anything else in the URL.
 */

const STATE_TTL_MS = 10 * 60_000;
export const CONNECT_LINK_TTL_MS = 24 * 3_600_000;

export function beginGoogleSignIn(o: { assistantId: string; userId: string | null; connectLinkId?: string | null; returnTo: string; purpose?: GooglePurpose }): string {
  const { verifier, challenge } = pkcePair();
  const id = newId("ost");
  const purpose = o.purpose ?? "calendar";
  db()
    .prepare("INSERT INTO oauth_states (id, assistant_id, user_id, connect_link_id, purpose, verifier_enc, return_to, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
    .run(id, o.assistantId, o.userId, o.connectLinkId ?? null, purpose, encrypt(verifier, `oauth_states:${id}`), o.returnTo, now() + STATE_TTL_MS);
  return googleAuthUrl(id, challenge, purpose);
}

export class SignInError extends Error {
  name = "SignInError";
}

type StateRow = {
  id: string;
  assistant_id: string;
  user_id: string | null;
  connect_link_id: string | null;
  purpose: GooglePurpose;
  verifier_enc: string;
  return_to: string;
  expires_at: number;
};

/** Finishes a sign-in: the state is consumed first (so a replayed callback fails), then the code is exchanged. */
export async function finishGoogleSignIn(o: { state: string; code: string; currentUserId: string | null }): Promise<{ connection: Connection; returnTo: string }> {
  const conn = db();
  const row = conn.prepare("DELETE FROM oauth_states WHERE id = ? RETURNING *").get(o.state) as StateRow | undefined;
  if (!row || row.expires_at < now()) throw new SignInError("This sign-in link has expired. Please start again.");
  // Started from the dashboard: only the same person can finish it.
  if (row.user_id && row.user_id !== o.currentUserId) throw new SignInError("Please finish connecting in the same account that started it.");
  if (row.connect_link_id) {
    const used = conn.prepare("UPDATE connect_links SET used_at = ? WHERE id = ? AND assistant_id = ? AND used_at IS NULL AND expires_at > ?").run(now(), row.connect_link_id, row.assistant_id, now()).changes;
    if (!used) throw new SignInError("This connect link was already used or has expired. Ask for a new one.");
  }
  let connection: Connection;
  try {
    const verifier = decrypt(row.verifier_enc, `oauth_states:${row.id}`);
    if (!verifier) throw new SignInError("Sign-in couldn't be verified. Please start again.");
    const tokens = await exchangeCode(o.code, verifier);
    connection = saveGoogleConnection({
      assistantId: row.assistant_id,
      userId: row.user_id,
      tokens,
      email: emailFromIdToken(tokens.id_token),
      purpose: row.purpose === "sheets" ? "sheets" : "calendar",
    });
  } catch (e) {
    // The link was claimed so two sign-ins can't both finish with it; a failed one gives it back.
    if (row.connect_link_id) conn.prepare("UPDATE connect_links SET used_at = NULL WHERE id = ? AND assistant_id = ?").run(row.connect_link_id, row.assistant_id);
    throw e;
  }
  enqueue("health_check", { connectionId: connection.id }, { dedupeKey: `health:${connection.id}`, runAt: now() + 60_000, maxAttempts: 1 });
  return { connection, returnTo: row.return_to };
}

const hash = (token: string) => crypto.createHash("sha256").update(token).digest("hex");

/** A signed, single-use link a client opens to connect their own Google account to one assistant. */
export function createConnectLink(assistantId: string, userId: string): { token: string; expiresAt: number } {
  const token = crypto.randomBytes(32).toString("base64url");
  const expiresAt = now() + CONNECT_LINK_TTL_MS;
  db()
    .prepare("INSERT INTO connect_links (id, assistant_id, token_hash, created_by, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?)")
    .run(newId("cnl"), assistantId, hash(token), userId, expiresAt, now());
  return { token, expiresAt };
}

export function findConnectLink(token: string): { id: string; assistant_id: string } | null {
  if (!/^[\w-]{20,80}$/.test(token)) return null;
  return (
    (db().prepare("SELECT id, assistant_id FROM connect_links WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?").get(hash(token), now()) as
      | { id: string; assistant_id: string }
      | undefined) || null
  );
}
