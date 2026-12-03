import { beforeEach, describe, expect, it, vi } from "vitest";
import { db, type User } from "@/lib/db";
import { makeUser } from "./helpers";

process.env.GOOGLE_CLIENT_ID = "client-123.apps.googleusercontent.com";
process.env.GOOGLE_CLIENT_SECRET = "shh";
process.env.APP_URL = "https://helphai.test";

// The fake Google token endpoint: returns whatever id_token claims the test sets.
let claims: Record<string, unknown> = {};
let tokenStatus = 200;
const tokenCalls: URLSearchParams[] = [];
vi.mock("@/lib/net", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/net")>();
  return {
    ...actual,
    fixedHostFetch: async (url: string, init: RequestInit) => {
      expect(url).toBe("https://oauth2.googleapis.com/token");
      tokenCalls.push(new URLSearchParams(String(init.body)));
      const idToken = `x.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.sig`;
      const body = tokenStatus === 200 ? { access_token: "at", expires_in: 3600, id_token: idToken } : { error: "invalid_grant" };
      return { status: tokenStatus, json: () => body, text: () => JSON.stringify(body) };
    },
  };
});

const sessions: string[] = [];
vi.mock("@/lib/auth", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth")>();
  return {
    ...actual,
    startSession: async (id: string) => {
      sessions.push(id);
    },
  };
});

// The browser's cookies for the callback request.
const jar = new Map<string, string>();
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)! } : undefined),
    delete: (o: string | { name: string }) => jar.delete(typeof o === "string" ? o : o.name),
    set: () => {},
  }),
}));

const startRoute = await import("@/app/api/auth/google/route");
const callbackRoute = await import("@/app/api/auth/google/callback/route");
const { identityFromIdToken } = await import("@/lib/google");
const { LOGIN_STATE_COOKIE, loginErrorMessage } = await import("@/lib/google-login");
const { verifyLogin } = await import("@/lib/auth");

const user = (id: string) => db().prepare("SELECT * FROM users WHERE id = ?").get(id) as User;
let ip = 0;

/** Clicks "Continue with Google": returns the state and nonce Google was sent, and sets the browser cookie. */
async function start(next?: string) {
  const res = await startRoute.GET(new Request(`https://helphai.test/api/auth/google${next ? `?next=${encodeURIComponent(next)}` : ""}`, { headers: { "x-forwarded-for": `10.1.0.${++ip % 250}` } }));
  expect(res.status).toBe(307);
  const google = new URL(res.headers.get("location")!);
  expect(google.origin).toBe("https://accounts.google.com");
  const cookie = res.headers.get("set-cookie") || "";
  expect(cookie).toMatch(new RegExp(`^${LOGIN_STATE_COOKIE}=`));
  expect(cookie.toLowerCase()).toContain("httponly");
  const state = google.searchParams.get("state")!;
  jar.set(LOGIN_STATE_COOKIE, state);
  return { state, nonce: google.searchParams.get("nonce")!, google };
}

/** Google sends the browser back. Returns where we redirect next. */
async function callback(state: string, extra = "code=abc") {
  const res = await callbackRoute.GET(new Request(`https://helphai.test/api/auth/google/callback?state=${encodeURIComponent(state)}&${extra}`));
  expect(res.status).toBe(307);
  return new URL(res.headers.get("location")!);
}

const identity = (nonce: string, over: Record<string, unknown> = {}) => ({
  iss: "https://accounts.google.com",
  aud: process.env.GOOGLE_CLIENT_ID,
  exp: Math.floor(Date.now() / 1000) + 600,
  nonce,
  sub: `g-${Math.random().toString(36).slice(2)}`,
  email: `${Math.random().toString(36).slice(2)}@agency.test`,
  email_verified: true,
  name: "Asha Agency",
  ...over,
});

const errorOf = (u: URL) => u.searchParams.get("error");

beforeEach(() => {
  sessions.length = 0;
  tokenCalls.length = 0;
  tokenStatus = 200;
  jar.clear();
});

describe("Continue with Google", () => {
  it("asks Google only for name and email, with PKCE and a nonce", async () => {
    const { google } = await start();
    expect(google.searchParams.get("scope")).toBe("openid email profile");
    expect(google.searchParams.get("redirect_uri")).toBe("https://helphai.test/api/auth/google/callback");
    expect(google.searchParams.get("code_challenge_method")).toBe("S256");
    expect(google.searchParams.get("access_type")).toBeNull();
    expect(google.searchParams.get("nonce")).toBeTruthy();
  });

  it("creates an owner account with no password for a new Google email", async () => {
    const { state, nonce } = await start();
    claims = identity(nonce, { email: "New.Agency@Example.test" });
    const to = await callback(state);
    expect(to.pathname).toBe("/app");
    expect(sessions).toHaveLength(1);
    const u = user(sessions[0]);
    expect(u).toMatchObject({ email: "new.agency@example.test", name: "Asha Agency", account_type: "owner", password_hash: "", google_sub: claims.sub });
    expect(tokenCalls[0].get("code_verifier")).toBeTruthy();
    expect(tokenCalls[0].get("redirect_uri")).toBe("https://helphai.test/api/auth/google/callback");
    // No password, so the password form can't be used to get in.
    expect(await verifyLogin(u.email, "")).toBeNull();
    expect(await verifyLogin(u.email, "anything")).toBeNull();
  });

  it("links an existing password account with the same verified email, and keeps the password working", async () => {
    const existing = makeUser();
    const { state, nonce } = await start();
    claims = identity(nonce, { email: existing.email.toUpperCase() });
    await callback(state);
    expect(sessions).toEqual([existing.id]);
    expect(user(existing.id).google_sub).toBe(claims.sub);
    expect(user(existing.id).password_hash).toBe("x");
  });

  it("finds a returning user by Google account id even after their Google email changed", async () => {
    const first = await start();
    claims = identity(first.nonce);
    await callback(first.state);
    const id = sessions[0];
    const again = await start();
    claims = identity(again.nonce, { sub: claims.sub, email: "renamed@agency.test" });
    await callback(again.state);
    expect(sessions).toEqual([id, id]);
  });

  it("refuses to link an account by an email Google hasn't verified", async () => {
    const existing = makeUser();
    const { state, nonce } = await start();
    claims = identity(nonce, { email: existing.email, email_verified: false });
    expect(errorOf(await callback(state))).toBe("unverified_email");
    expect(sessions).toEqual([]);
    expect(user(existing.id).google_sub).toBeNull();
  });

  it("refuses an account already linked to a different Google account", async () => {
    const existing = makeUser();
    db().prepare("UPDATE users SET google_sub = 'g-original' WHERE id = ?").run(existing.id);
    const { state, nonce } = await start();
    claims = identity(nonce, { email: existing.email, sub: "g-someone-else" });
    expect(errorOf(await callback(state))).toBe("other_google");
    expect(sessions).toEqual([]);
  });

  it("only finishes in the browser that started it (no login CSRF)", async () => {
    const { state, nonce } = await start();
    claims = identity(nonce);
    jar.clear(); // the victim's browser never started this sign-in
    expect(errorOf(await callback(state))).toBe("other_browser");
    jar.set(LOGIN_STATE_COOKIE, "lgs_someotherstate");
    expect(errorOf(await callback(state))).toBe("expired"); // and the state is single use
    expect(sessions).toEqual([]);
  });

  it("can't be replayed", async () => {
    const { state, nonce } = await start();
    claims = identity(nonce);
    await callback(state);
    jar.set(LOGIN_STATE_COOKIE, state);
    expect(errorOf(await callback(state))).toBe("expired");
    expect(sessions).toHaveLength(1);
  });

  it("rejects an expired state", async () => {
    const { state, nonce } = await start();
    claims = identity(nonce);
    db().prepare("UPDATE login_states SET expires_at = 1 WHERE id = ?").run(state);
    expect(errorOf(await callback(state))).toBe("expired");
  });

  it("rejects an identity for another sign-in, another app, or from someone else", async () => {
    for (const bad of [{ nonce: "wrong" }, { aud: "other-app" }, { iss: "https://evil.test" }, { exp: 1000 }, { sub: "" }]) {
      const { state, nonce } = await start();
      claims = identity(nonce, bad);
      expect(errorOf(await callback(state))).toBe("failed");
    }
    expect(sessions).toEqual([]);
  });

  it("handles Google refusing the code, and the user cancelling", async () => {
    const a = await start();
    tokenStatus = 400;
    expect(errorOf(await callback(a.state))).toBe("failed");
    const b = await start();
    expect(errorOf(await callback(b.state, "error=access_denied"))).toBe("cancelled");
    expect(sessions).toEqual([]);
  });

  it("returns to a safe next page only", async () => {
    const a = await start("/app/a/ast_1/integrations");
    claims = identity(a.nonce);
    expect((await callback(a.state)).pathname).toBe("/app/a/ast_1/integrations");
    const b = await start("//evil.test/x");
    claims = identity(b.nonce);
    const to = await callback(b.state);
    expect(to.origin).toBe("https://helphai.test");
    expect(to.pathname).toBe("/app");
  });

  it("makes ADMIN_EMAILS admins", async () => {
    process.env.ADMIN_EMAILS = "boss@helphai.test";
    try {
      const { state, nonce } = await start();
      claims = identity(nonce, { email: "boss@helphai.test" });
      await callback(state);
      expect(user(sessions[0]).role).toBe("admin");
    } finally {
      delete process.env.ADMIN_EMAILS;
    }
  });

  it("is hidden and refused when Google isn't configured", async () => {
    const id = process.env.GOOGLE_CLIENT_ID;
    delete process.env.GOOGLE_CLIENT_ID;
    try {
      const res = await startRoute.GET(new Request("https://helphai.test/api/auth/google"));
      expect(errorOf(new URL(res.headers.get("location")!))).toBe("not_set_up");
    } finally {
      process.env.GOOGLE_CLIENT_ID = id;
    }
  });
});

describe("login page error codes", () => {
  it("shows fixed messages only, never text from the URL", () => {
    expect(loginErrorMessage("other_browser")).toMatch(/same browser/);
    expect(loginErrorMessage("Your account is suspended, call +91…")).toBe("");
    expect(loginErrorMessage("toString")).toBe("");
    expect(loginErrorMessage(undefined)).toBe("");
  });
});

describe("identityFromIdToken", () => {
  it("accepts the short issuer form and a string email_verified", () => {
    const c = identity("n", { iss: "accounts.google.com", email_verified: "true" });
    const t = `x.${Buffer.from(JSON.stringify(c)).toString("base64url")}.s`;
    expect(identityFromIdToken(t, "n")).toMatchObject({ sub: c.sub, emailVerified: true });
  });
  it("rejects garbage", () => {
    expect(() => identityFromIdToken("not-a-jwt", "n")).toThrow();
    expect(() => identityFromIdToken(undefined, "n")).toThrow();
  });
});
