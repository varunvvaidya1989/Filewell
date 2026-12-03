import "server-only";
import crypto from "node:crypto";
import { db, now, type User } from "@/lib/db";
import { newId } from "@/lib/ids";
import { decrypt, encrypt } from "@/lib/secrets";
import { adminEmails, getUserById, promoteIfAdmin } from "@/lib/auth";
import { exchangeLoginCode, googleLoginUrl, identityFromIdToken, pkcePair, type GoogleIdentity } from "@/lib/google";
import { safeNextPath } from "@/lib/config";

/**
 * Sign in with Google for agency (and client) accounts.
 * - The `state` is a single-use row holding the PKCE verifier (encrypted), the nonce and where to go next.
 *   The same state id is also kept in a short-lived cookie, so a callback only finishes in the browser
 *   that started it (stops someone signing a victim into the attacker's account).
 * - Accounts are matched by Google's stable account id; the first time, by email, but only an email
 *   Google has verified. A new email makes a new owner account with no password.
 */

const STATE_TTL_MS = 10 * 60_000;
export const LOGIN_STATE_COOKIE = "fw_glogin";

/** What the login page says for each `?error=` code (codes only, so a link can't make it show other text). */
export const LOGIN_ERRORS = {
  not_set_up: "Sign in with Google isn't set up on this server.",
  too_many: "Too many attempts. Try again in a few minutes.",
  cancelled: "Google sign-in was cancelled.",
  unfinished: "Google sign-in didn't finish. Please try again.",
  expired: "This sign-in has expired. Please try again.",
  other_browser: "Please finish signing in in the same browser you started in.",
  unverified_email: "Google hasn't verified this account's email address, so it can't be used to sign in.",
  other_google: "This HelpHai account is linked to a different Google account. Sign in with that one, or with your password.",
  failed: "Google sign-in failed. Please try again.",
} as const;
export type LoginErrorCode = keyof typeof LOGIN_ERRORS;
export const loginErrorMessage = (code: string | undefined) => (code && Object.hasOwn(LOGIN_ERRORS, code) ? LOGIN_ERRORS[code as LoginErrorCode] : "");

export class GoogleLoginError extends Error {
  name = "GoogleLoginError";
  constructor(public code: LoginErrorCode) {
    super(LOGIN_ERRORS[code]);
  }
}

export function beginGoogleLogin(next: string | null | undefined): { state: string; url: string } {
  const { verifier, challenge } = pkcePair();
  const state = newId("lgs");
  const nonce = crypto.randomBytes(24).toString("base64url");
  db()
    .prepare("INSERT INTO login_states (id, verifier_enc, nonce, next_path, expires_at) VALUES (?, ?, ?, ?, ?)")
    .run(state, encrypt(verifier, `login_states:${state}`), nonce, safeNextPath(next), now() + STATE_TTL_MS);
  db().prepare("DELETE FROM login_states WHERE expires_at < ?").run(now());
  return { state, url: googleLoginUrl(state, challenge, nonce) };
}

type StateRow = { id: string; verifier_enc: string; nonce: string; next_path: string; expires_at: number };

/** Finishes a sign-in and returns the account to start a session for. The state is consumed first. */
export async function finishGoogleLogin(o: { state: string; code: string; browserState: string | undefined }): Promise<{ user: User; next: string }> {
  const row = db().prepare("DELETE FROM login_states WHERE id = ? RETURNING *").get(o.state) as StateRow | undefined;
  if (!row || row.expires_at < now()) throw new GoogleLoginError("expired");
  if (!o.browserState || o.browserState !== row.id) throw new GoogleLoginError("other_browser");
  const verifier = decrypt(row.verifier_enc, `login_states:${row.id}`);
  if (!verifier) throw new GoogleLoginError("failed");
  const tokens = await exchangeLoginCode(o.code, verifier);
  const identity = identityFromIdToken(tokens.id_token, row.nonce);
  return { user: userForGoogle(identity), next: safeNextPath(row.next_path) };
}

/** Finds (or links, or creates) the account for a Google identity. */
export function userForGoogle(g: GoogleIdentity): User {
  const conn = db();
  const linked = conn.prepare("SELECT * FROM users WHERE google_sub = ?").get(g.sub) as User | undefined;
  if (linked) return promoteIfAdmin(linked);

  if (!g.emailVerified) throw new GoogleLoginError("unverified_email");
  const byEmail = conn.prepare("SELECT * FROM users WHERE email = ?").get(g.email) as User | undefined;
  if (byEmail) {
    if (byEmail.google_sub) throw new GoogleLoginError("other_google");
    const ok = conn.prepare("UPDATE users SET google_sub = ? WHERE id = ? AND google_sub IS NULL").run(g.sub, byEmail.id).changes;
    if (!ok) throw new GoogleLoginError("unfinished");
    return promoteIfAdmin({ ...byEmail, google_sub: g.sub });
  }

  const id = newId("usr");
  const role = adminEmails().includes(g.email) ? "admin" : "user";
  try {
    conn
      .prepare("INSERT INTO users (id, email, name, password_hash, role, google_sub, created_at) VALUES (?, ?, ?, '', ?, ?, ?)")
      .run(id, g.email, g.name, role, g.sub, now());
  } catch (e) {
    // Two sign-ins for the same new account at once: the other one made it, so use that.
    if ((e as { code?: string }).code === "SQLITE_CONSTRAINT_UNIQUE") {
      const other = conn.prepare("SELECT * FROM users WHERE google_sub = ?").get(g.sub) as User | undefined;
      if (other) return other;
      throw new GoogleLoginError("unfinished");
    }
    throw e;
  }
  return getUserById(id)!;
}
