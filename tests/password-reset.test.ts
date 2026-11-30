import { beforeEach, describe, expect, it, vi } from "vitest";
import bcrypt from "bcryptjs";
import { db, type User } from "@/lib/db";
import { createInvite, createClientFromInvite } from "@/lib/clients";
import { makeUser, grant, seed } from "./helpers";

let signedIn: User | null = null;
const sessions: string[] = [];
vi.mock("@/lib/auth", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth")>();
  return {
    ...actual,
    currentUser: async () => signedIn,
    startSession: async (id: string) => {
      sessions.push(id);
    },
  };
});

const { sessionStillValid } = await import("@/lib/auth");
const { createClientResetLink, createResetLink, redeemResetLink, viewReset } = await import("@/lib/password-reset");
const resetLinkRoute = await import("@/app/api/clients/[id]/reset-link/route");
const resetRoute = await import("@/app/api/password-reset/[token]/route");

const APP = "https://app.test";
const tokenOf = (url: string) => url.split("/reset/")[1];
const user = (id: string) => db().prepare("SELECT * FROM users WHERE id = ?").get(id) as User;
const params = <T,>(p: T) => ({ params: Promise.resolve(p) });
const post = (body?: unknown, ip = `10.1.0.${Math.floor(Math.random() * 250)}`) =>
  new Request("http://test.local/x", {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": ip },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

async function status(fn: () => unknown) {
  try {
    await fn();
    return "ok";
  } catch (e) {
    return (e as { status?: number }).status ?? (e as Error).message;
  }
}

/** An agency with one client account created from an invite. */
async function agencyWithClient() {
  const f = seed();
  const inv = createInvite(f.owner, { email: `c${Math.random()}@x.example`, assistantIds: [f.assistantId], permissions: ["knowledge"] }, APP);
  const clientId = await createClientFromInvite(inv.url.split("/invite/")[1], { name: "Client", password: "original-pass" });
  return { ...f, client: user(clientId) };
}

beforeEach(() => {
  signedIn = null;
  sessions.length = 0;
});

describe("sessionStillValid", () => {
  it("keeps sessions when the password was never reset", () => {
    expect(sessionStillValid(1000, { password_changed_at: null })).toBe(true);
  });
  it("rejects sessions issued before a reset, keeps ones issued after", () => {
    const changedAt = 1_800_000_000_500; // ms
    expect(sessionStillValid(1_799_999_999, { password_changed_at: changedAt })).toBe(false);
    expect(sessionStillValid(1_800_000_000, { password_changed_at: changedAt })).toBe(true);
    expect(sessionStillValid(1_800_000_100, { password_changed_at: changedAt })).toBe(true);
    expect(sessionStillValid(undefined, { password_changed_at: changedAt })).toBe(false);
  });
});

describe("reset links", () => {
  it("set a new password once and record when it changed", async () => {
    const { client } = await agencyWithClient();
    const { url } = createResetLink(client.id, null, APP);
    expect(viewReset(tokenOf(url))).toEqual({ status: "valid", email: client.email });
    const before = Date.now();
    expect(await redeemResetLink(tokenOf(url), "brand-new-pass")).toBe(client.id);
    const after = user(client.id);
    expect(await bcrypt.compare("brand-new-pass", after.password_hash)).toBe(true);
    expect(await bcrypt.compare("original-pass", after.password_hash)).toBe(false);
    expect(after.password_changed_at).toBeGreaterThanOrEqual(before);
    expect(viewReset(tokenOf(url))?.status).toBe("used");
    expect(await status(() => redeemResetLink(tokenOf(url), "another-pass"))).toBe(410);
  });

  it("store only a hash of the token", async () => {
    const { client } = await agencyWithClient();
    const { url } = createResetLink(client.id, null, APP);
    const rows = db().prepare("SELECT * FROM password_resets WHERE user_id = ?").all(client.id);
    expect(JSON.stringify(rows)).not.toContain(tokenOf(url));
  });

  it("expire after 24 hours", async () => {
    const { client } = await agencyWithClient();
    const { url } = createResetLink(client.id, null, APP);
    db().prepare("UPDATE password_resets SET expires_at = 1 WHERE user_id = ?").run(client.id);
    expect(viewReset(tokenOf(url))?.status).toBe("expired");
    expect(await status(() => redeemResetLink(tokenOf(url), "brand-new-pass"))).toBe(410);
  });

  it("cancel earlier links when a new one is made", async () => {
    const { client } = await agencyWithClient();
    const first = createResetLink(client.id, null, APP);
    const second = createResetLink(client.id, null, APP);
    expect(await status(() => redeemResetLink(tokenOf(first.url), "brand-new-pass"))).toBe(410);
    expect(await status(() => redeemResetLink(tokenOf(second.url), "brand-new-pass"))).toBe("ok");
  });

  it("let only one of two simultaneous uses through", async () => {
    const { client } = await agencyWithClient();
    const t = tokenOf(createResetLink(client.id, null, APP).url);
    const results = await Promise.allSettled([redeemResetLink(t, "first-password"), redeemResetLink(t, "second-password")]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect((results.find((r) => r.status === "rejected") as PromiseRejectedResult).reason.status).toBe(410);
  });

  it("reject unknown tokens", async () => {
    expect(viewReset("nope")).toBeNull();
    expect(await status(() => redeemResetLink("nope", "brand-new-pass"))).toBe(404);
  });
});

describe("who can create reset links", () => {
  it("an agency, for its own client accounts", async () => {
    const f = await agencyWithClient();
    expect(createClientResetLink(f.owner, f.client.id, APP).url.startsWith(`${APP}/reset/`)).toBe(true);
  });

  it("not for another agency's client", async () => {
    const f = await agencyWithClient();
    const other = seed();
    expect(await status(() => createClientResetLink(other.owner, f.client.id, APP))).toBe(404);
  });

  it("not for an owner account that was given access (prevents account takeover)", async () => {
    const f = seed();
    const otherAgency = makeUser(); // an owner account
    grant(otherAgency, f.assistantId, ["inbox"]);
    expect(await status(() => createClientResetLink(f.owner, otherAgency.id, APP))).toBe(404);
  });

  it("not for a client whose access was removed", async () => {
    const f = await agencyWithClient();
    db().prepare("DELETE FROM assistant_access WHERE user_id = ?").run(f.client.id);
    expect(await status(() => createClientResetLink(f.owner, f.client.id, APP))).toBe(404);
  });

  it("not by client accounts", async () => {
    const f = await agencyWithClient();
    expect(await status(() => createClientResetLink(f.client, f.client.id, APP))).toBe(403);
  });
});

describe("over HTTP", () => {
  it("agency creates a link, the client sets a password and is signed in", async () => {
    const f = await agencyWithClient();
    signedIn = f.owner;
    const res = await resetLinkRoute.POST(post(), params({ id: f.client.id }));
    expect(res.status).toBe(201);
    const { reset } = (await res.json()) as { reset: { url: string } };

    signedIn = null;
    const done = await resetRoute.POST(post({ password: "brand-new-pass" }), params({ token: tokenOf(reset.url) }));
    expect(done.status).toBe(200);
    expect(sessions).toEqual([f.client.id]);
  });

  it("client accounts can't create reset links", async () => {
    const f = await agencyWithClient();
    signedIn = f.client;
    expect((await resetLinkRoute.POST(post(), params({ id: f.client.id }))).status).toBe(403);
  });

  it("validates the new password", async () => {
    const f = await agencyWithClient();
    const t = tokenOf(createResetLink(f.client.id, null, APP).url);
    expect((await resetRoute.POST(post({ password: "short" }), params({ token: t }))).status).toBe(400);
  });

  it("rate-limits guessing from one address", async () => {
    let last = 0;
    for (let i = 0; i < 22; i++) last = (await resetRoute.POST(post({ password: "brand-new-pass" }, "203.0.113.77"), params({ token: "guess" }))).status;
    expect(last).toBe(429);
  });
});
