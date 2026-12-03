import "server-only";
import crypto from "node:crypto";
import { fixedHostFetch, NetError } from "@/lib/net";

/**
 * Google OAuth (authorization code + PKCE, offline access) for the scheduler's calendar connection
 * and for Sheets records. The two are separate sign-ins with separate grants (`purpose`).
 * One fixed redirect URI for every assistant: register `${APP_URL}/api/connections/google/callback`
 * in the Google Cloud console. The assistant is found from the single-use `state`.
 *
 * Scopes: the narrowest that cover the scheduler. Check Google's current list before publishing the app.
 *  - calendar.calendarlist.readonly: list calendars so the owner can map staff and rooms to them.
 *  - calendar.freebusy: availability without reading event details.
 *  - calendar.events: write bookings as events, and read start/end/summary for the setup draft.
 * While the consent screen is in "Testing", Google expires refresh tokens after 7 days.
 *
 * Sheets asks only for drive.file: HelpHai can open just the spreadsheets the owner picks in the
 * Google Picker. Google classes it as non-sensitive, so it needs no app verification, and a business
 * that only uses Sheets never grants calendar access.
 */

export type GooglePurpose = "calendar" | "sheets";

export const GOOGLE_SCOPES: Record<GooglePurpose, string[]> = {
  calendar: [
    "openid",
    "email",
    "https://www.googleapis.com/auth/calendar.calendarlist.readonly",
    "https://www.googleapis.com/auth/calendar.freebusy",
    "https://www.googleapis.com/auth/calendar.events",
  ],
  sheets: ["openid", "email", "https://www.googleapis.com/auth/drive.file"],
};

export const GOOGLE_HOSTS = ["oauth2.googleapis.com", "www.googleapis.com", "accounts.google.com", "sheets.googleapis.com"];
const TOKEN_URL = "https://oauth2.googleapis.com/token";

export const googleConfigured = () => Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
export const googleRedirectUri = () => `${(process.env.APP_URL || "http://localhost:3000").replace(/\/$/, "")}/api/connections/google/callback`;

export function pkcePair(): { verifier: string; challenge: string } {
  const verifier = crypto.randomBytes(48).toString("base64url");
  return { verifier, challenge: crypto.createHash("sha256").update(verifier).digest("base64url") };
}

/** Google Picker (browser) settings: an API key restricted to the Picker API and the Cloud project number. */
export const pickerConfig = () =>
  process.env.GOOGLE_PICKER_API_KEY && process.env.GOOGLE_PROJECT_NUMBER
    ? { apiKey: process.env.GOOGLE_PICKER_API_KEY, appId: process.env.GOOGLE_PROJECT_NUMBER, clientId: process.env.GOOGLE_CLIENT_ID || "" }
    : null;

export function googleAuthUrl(state: string, challenge: string, purpose: GooglePurpose = "calendar", loginHint?: string): string {
  const u = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  u.search = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID || "",
    redirect_uri: googleRedirectUri(),
    response_type: "code",
    scope: GOOGLE_SCOPES[purpose].join(" "),
    access_type: "offline",
    // Always ask, so Google returns a refresh token even on a reconnect.
    prompt: "consent",
    include_granted_scopes: "false",
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
    ...(loginHint ? { login_hint: loginHint } : {}),
  }).toString();
  return u.toString();
}

export type GoogleTokens = {
  access_token: string;
  /** Absent on a refresh unless Google rotated it. */
  refresh_token?: string;
  expires_in: number;
  scope?: string;
  id_token?: string;
};

/** invalid_grant: the refresh token was revoked or expired; the owner must sign in again. */
export class GoogleAuthError extends Error {
  constructor(
    public code: string,
    message: string,
  ) {
    super(message);
    this.name = "GoogleAuthError";
  }
}

async function tokenRequest(params: Record<string, string>): Promise<GoogleTokens> {
  const res = await fixedHostFetch(
    TOKEN_URL,
    {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: process.env.GOOGLE_CLIENT_ID || "", client_secret: process.env.GOOGLE_CLIENT_SECRET || "", ...params }).toString(),
    },
    GOOGLE_HOSTS,
    { timeoutMs: 10_000, maxBytes: 64_000 },
  );
  let body: Record<string, unknown> = {};
  try {
    body = res.json();
  } catch {
    /* not JSON */
  }
  if (res.status !== 200 || typeof body.access_token !== "string") {
    const code = typeof body.error === "string" ? body.error : `http_${res.status}`;
    throw new GoogleAuthError(code, String(body.error_description || code));
  }
  return body as unknown as GoogleTokens;
}

export const exchangeCode = (code: string, verifier: string) =>
  tokenRequest({ grant_type: "authorization_code", code, code_verifier: verifier, redirect_uri: googleRedirectUri() });

export const refreshAccessToken = (refreshToken: string) => tokenRequest({ grant_type: "refresh_token", refresh_token: refreshToken });

/** Best effort: tells Google to drop the grant when the owner disconnects. */
export async function revokeToken(token: string): Promise<void> {
  try {
    await fixedHostFetch(
      "https://oauth2.googleapis.com/revoke",
      { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ token }).toString() },
      GOOGLE_HOSTS,
      { timeoutMs: 5_000, maxBytes: 16_000 },
    );
  } catch (e) {
    if (!(e instanceof NetError)) throw e;
  }
}

/** The signed-in email from the id_token (it came straight from Google's token endpoint over TLS). */
export function emailFromIdToken(idToken: string | undefined): string | null {
  if (!idToken) return null;
  try {
    const payload = JSON.parse(Buffer.from(idToken.split(".")[1], "base64url").toString("utf8")) as { email?: string };
    return typeof payload.email === "string" ? payload.email.slice(0, 200) : null;
  } catch {
    return null;
  }
}

/*
 * Sign in with Google (agency accounts). A separate grant from the assistant connections above:
 * only `openid email profile`, no offline access, so Google needs no app review for it.
 * Register `${APP_URL}/api/auth/google/callback` as a second redirect URI on the same OAuth client.
 */

export const LOGIN_SCOPES = ["openid", "email", "profile"];
export const loginRedirectUri = () => `${(process.env.APP_URL || "http://localhost:3000").replace(/\/$/, "")}/api/auth/google/callback`;

export function googleLoginUrl(state: string, challenge: string, nonce: string): string {
  const u = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  u.search = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID || "",
    redirect_uri: loginRedirectUri(),
    response_type: "code",
    scope: LOGIN_SCOPES.join(" "),
    prompt: "select_account",
    state,
    nonce,
    code_challenge: challenge,
    code_challenge_method: "S256",
  }).toString();
  return u.toString();
}

export const exchangeLoginCode = (code: string, verifier: string) =>
  tokenRequest({ grant_type: "authorization_code", code, code_verifier: verifier, redirect_uri: loginRedirectUri() });

export type GoogleIdentity = { sub: string; email: string; emailVerified: boolean; name: string };

/**
 * Reads and checks the id_token from a sign-in. It came straight from Google's token endpoint over
 * TLS in exchange for our client secret, so (per OpenID Connect) its signature needn't be checked,
 * but the claims are: issuer, audience, expiry and the nonce we sent.
 */
export function identityFromIdToken(idToken: string | undefined, nonce: string, nowMs = Date.now()): GoogleIdentity {
  const bad = (why: string) => new GoogleAuthError("bad_id_token", why);
  if (!idToken) throw bad("Google didn't return an identity.");
  let c: Record<string, unknown>;
  try {
    c = JSON.parse(Buffer.from(idToken.split(".")[1] ?? "", "base64url").toString("utf8"));
  } catch {
    throw bad("Google's identity couldn't be read.");
  }
  if (c.iss !== "https://accounts.google.com" && c.iss !== "accounts.google.com") throw bad("The identity isn't from Google.");
  const aud = Array.isArray(c.aud) ? c.aud : [c.aud];
  if (!process.env.GOOGLE_CLIENT_ID || !aud.includes(process.env.GOOGLE_CLIENT_ID)) throw bad("The identity is for a different app.");
  if (typeof c.exp !== "number" || c.exp * 1000 < nowMs - 60_000) throw bad("The identity has expired.");
  if (typeof c.nonce !== "string" || c.nonce !== nonce) throw bad("The identity doesn't match this sign-in.");
  if (typeof c.sub !== "string" || !c.sub || c.sub.length > 255) throw bad("The identity has no account id.");
  if (typeof c.email !== "string" || !c.email.includes("@") || c.email.length > 200) throw bad("Google didn't share an email address.");
  return {
    sub: c.sub,
    email: c.email.toLowerCase(),
    emailVerified: c.email_verified === true || c.email_verified === "true",
    name: typeof c.name === "string" ? c.name.slice(0, 100) : "",
  };
}
