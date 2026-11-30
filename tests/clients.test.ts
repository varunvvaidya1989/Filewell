import { describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { checkAssistant } from "@/lib/access";
import {
  acceptInvite,
  clientSeatsUsed,
  createClientFromInvite,
  createInvite,
  listAssistantsFor,
  listClients,
  listPendingInvites,
  removeClient,
  revokeInvite,
  setClientAccess,
  viewInvite,
} from "@/lib/clients";
import type { User } from "@/lib/db";
import { grant, makeUser, seed } from "./helpers";

const APP = "https://app.test";
const tokenOf = (url: string) => url.split("/invite/")[1];
const user = (id: string) => db().prepare("SELECT * FROM users WHERE id = ?").get(id) as User;
const perms = (assistantId: string, userId: string) =>
  ((db().prepare("SELECT permissions FROM assistant_access WHERE assistant_id = ? AND user_id = ?").get(assistantId, userId) as { permissions: string } | undefined)
    ?.permissions || "")
    .split(",")
    .filter(Boolean)
    .sort();

/** An agency on a paid plan with one assistant. */
function agency(plan: "growth" | "agency" = "agency") {
  const f = seed();
  db().prepare("UPDATE users SET plan = ? WHERE id = ?").run(plan, f.owner.id);
  return { ...f, owner: user(f.owner.id) };
}

async function status(fn: () => unknown) {
  try {
    await fn();
    return "ok";
  } catch (e) {
    return (e as { status?: number }).status ?? (e as Error).message;
  }
}

describe("createInvite", () => {
  it("returns a single-use link and stores only a hash of the token", () => {
    const f = agency();
    const inv = createInvite(f.owner, { email: "Client@Shop.Example", assistantIds: [f.assistantId], permissions: ["knowledge"] }, APP);
    expect(inv.url.startsWith(`${APP}/invite/`)).toBe(true);
    const row = db().prepare("SELECT * FROM invites WHERE id = ?").get(inv.id) as Record<string, string>;
    expect(row.email).toBe("client@shop.example");
    expect(JSON.stringify(row)).not.toContain(tokenOf(inv.url));
  });

  it("refuses on the Free plan", async () => {
    const f = seed(); // seed() owner is on Agency; make a Free one
    db().prepare("UPDATE users SET plan = 'free' WHERE id = ?").run(f.owner.id);
    expect(await status(() => createInvite(user(f.owner.id), { email: "a@b.example", assistantIds: [f.assistantId], permissions: ["knowledge"] }, APP))).toBe(402);
  });

  it("validates email, permissions and assistants", async () => {
    const f = agency();
    const other = agency();
    const mk = (over: Partial<{ email: string; assistantIds: string[]; permissions: string[] }>) => () =>
      createInvite(f.owner, { email: "c@d.example", assistantIds: [f.assistantId], permissions: ["knowledge"], ...over }, APP);
    expect(await status(mk({ email: f.owner.email }))).toBe(400);
    expect(await status(mk({ permissions: [] }))).toBe(400);
    expect(await status(mk({ permissions: ["manage"] }))).toBe(400); // clients can never manage
    expect(await status(mk({ permissions: ["reply"] }))).toBe("ok"); // reply is grantable since WhatsApp hand-off
    expect(await status(mk({ assistantIds: [] }))).toBe(400);
    expect(await status(mk({ assistantIds: [other.assistantId] }))).toBe(404);
  });

  it("can't be used by client accounts", async () => {
    const f = agency();
    const inv = createInvite(f.owner, { email: "c1@x.example", assistantIds: [f.assistantId], permissions: ["knowledge"] }, APP);
    const clientId = await createClientFromInvite(tokenOf(inv.url), { name: "C", password: "password123" });
    expect(await status(() => createInvite(user(clientId), { email: "c2@x.example", assistantIds: [f.assistantId], permissions: ["knowledge"] }, APP))).toBe(403);
  });

  it("enforces the plan's client-login limit, counting pending invites", async () => {
    const f = agency("growth"); // 5 client logins
    for (let i = 0; i < 5; i++) createInvite(f.owner, { email: `p${i}@x.example`, assistantIds: [f.assistantId], permissions: ["inbox"] }, APP);
    expect(clientSeatsUsed(f.owner.id)).toBe(5);
    expect(await status(() => createInvite(f.owner, { email: "p5@x.example", assistantIds: [f.assistantId], permissions: ["inbox"] }, APP))).toBe(402);
    // Re-inviting someone already pending doesn't need a new seat.
    expect(await status(() => createInvite(f.owner, { email: "p0@x.example", assistantIds: [f.assistantId], permissions: ["knowledge"] }, APP))).toBe("ok");
    expect(clientSeatsUsed(f.owner.id)).toBe(5);
    // Revoking frees a seat.
    revokeInvite(f.owner, listPendingInvites(f.owner.id).find((i) => i.email === "p1@x.example")!.id);
    expect(await status(() => createInvite(f.owner, { email: "p5@x.example", assistantIds: [f.assistantId], permissions: ["inbox"] }, APP))).toBe("ok");
  });
});

describe("accepting invites", () => {
  it("creates a client account with exactly the invited access", async () => {
    const f = agency();
    const second = seed();
    db().prepare("UPDATE assistants SET user_id = ? WHERE id = ?").run(f.owner.id, second.assistantId); // owner has 2 assistants
    const inv = createInvite(f.owner, { email: "new@client.example", assistantIds: [f.assistantId], permissions: ["knowledge"] }, APP);
    const id = await createClientFromInvite(tokenOf(inv.url), { name: "New Client", password: "password123" });
    const u = user(id);
    expect(u.account_type).toBe("client");
    expect(u.email).toBe("new@client.example");
    expect(u.password_hash).not.toBe("password123");
    expect(perms(f.assistantId, id)).toEqual(["knowledge"]);
    expect(perms(second.assistantId, id)).toEqual([]);
    expect(checkAssistant(u, f.assistantId, "knowledge").ok).toBe(true);
    expect(checkAssistant(u, f.assistantId, "inbox")).toEqual({ ok: false, reason: "forbidden" });
    expect(checkAssistant(u, f.assistantId, "manage")).toEqual({ ok: false, reason: "forbidden" });
    expect(checkAssistant(u, second.assistantId)).toEqual({ ok: false, reason: "not_found" });
  });

  it("works only once", async () => {
    const f = agency();
    const inv = createInvite(f.owner, { email: "once@client.example", assistantIds: [f.assistantId], permissions: ["inbox"] }, APP);
    await createClientFromInvite(tokenOf(inv.url), { name: "A", password: "password123" });
    expect(viewInvite(tokenOf(inv.url))?.status).toBe("used");
    expect(await status(() => createClientFromInvite(tokenOf(inv.url), { name: "B", password: "password123" }))).toBe(410);
  });

  it("lets only one of two simultaneous signups through", async () => {
    const f = agency();
    const inv = createInvite(f.owner, { email: "race@client.example", assistantIds: [f.assistantId], permissions: ["inbox"] }, APP);
    const t = tokenOf(inv.url);
    const results = await Promise.allSettled([
      createClientFromInvite(t, { name: "One", password: "password123" }),
      createClientFromInvite(t, { name: "Two", password: "password123" }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const failed = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect(failed.reason.status).toBe(410);
    expect((db().prepare("SELECT COUNT(*) n FROM users WHERE email = ?").get("race@client.example") as { n: number }).n).toBe(1);
  });

  it("rejects expired, revoked and unknown links", async () => {
    const f = agency();
    const expired = createInvite(f.owner, { email: "e@x.example", assistantIds: [f.assistantId], permissions: ["inbox"] }, APP);
    db().prepare("UPDATE invites SET expires_at = 1 WHERE id = ?").run(expired.id);
    const revoked = createInvite(f.owner, { email: "r@x.example", assistantIds: [f.assistantId], permissions: ["inbox"] }, APP);
    revokeInvite(f.owner, revoked.id);
    expect(viewInvite(tokenOf(expired.url))?.status).toBe("expired");
    expect(viewInvite(tokenOf(revoked.url))?.status).toBe("revoked");
    expect(viewInvite("not-a-real-token")).toBeNull();
    for (const t of [tokenOf(expired.url), tokenOf(revoked.url)])
      expect(await status(() => createClientFromInvite(t, { name: "X", password: "password123" }))).toBe(410);
    expect(await status(() => createClientFromInvite("nope", { name: "X", password: "password123" }))).toBe(404);
  });

  it("asks existing users to log in instead of creating a second account", async () => {
    const f = agency();
    const existing = makeUser();
    const inv = createInvite(f.owner, { email: existing.email, assistantIds: [f.assistantId], permissions: ["inbox"] }, APP);
    expect(viewInvite(tokenOf(inv.url))?.accountExists).toBe(true);
    expect(await status(() => createClientFromInvite(tokenOf(inv.url), { name: "X", password: "password123" }))).toBe(409);
  });

  it("lets a signed-in user with the invited email accept, merging permissions", async () => {
    const f = agency();
    const existing = makeUser();
    grant(existing, f.assistantId, ["knowledge"]);
    const inv = createInvite(f.owner, { email: existing.email, assistantIds: [f.assistantId], permissions: ["inbox"] }, APP);
    acceptInvite(tokenOf(inv.url), existing);
    expect(perms(f.assistantId, existing.id)).toEqual(["inbox", "knowledge"]);
    expect(user(existing.id).account_type).toBe("owner"); // an agency invited by another agency stays an agency
  });

  it("refuses a signed-in user with a different email", async () => {
    const f = agency();
    const inv = createInvite(f.owner, { email: "someone@x.example", assistantIds: [f.assistantId], permissions: ["inbox"] }, APP);
    const wrong = makeUser();
    expect(await status(() => acceptInvite(tokenOf(inv.url), wrong))).toBe(403);
    expect(perms(f.assistantId, wrong.id)).toEqual([]);
  });
});

describe("managing clients", () => {
  async function withClient() {
    const f = agency();
    const inv = createInvite(f.owner, { email: `m${Math.random()}@x.example`, assistantIds: [f.assistantId], permissions: ["knowledge", "inbox"] }, APP);
    const clientId = await createClientFromInvite(tokenOf(inv.url), { name: "Client", password: "password123" });
    return { ...f, clientId };
  }

  it("lists clients with their access", async () => {
    const f = await withClient();
    const list = listClients(f.owner.id);
    expect(list).toHaveLength(1);
    expect(list[0].access).toEqual([{ assistantId: f.assistantId, assistantName: "Test bot", permissions: ["knowledge", "inbox"] }]);
  });

  it("changes permissions and removes access when emptied", async () => {
    const f = await withClient();
    setClientAccess(f.owner, f.clientId, f.assistantId, ["inbox", "manage"]); // manage is dropped
    expect(perms(f.assistantId, f.clientId)).toEqual(["inbox"]);
    setClientAccess(f.owner, f.clientId, f.assistantId, []);
    expect(perms(f.assistantId, f.clientId)).toEqual([]);
    expect(listClients(f.owner.id)).toHaveLength(0);
  });

  it("can add another of the owner's assistants for an existing client", async () => {
    const f = await withClient();
    const extra = seed();
    db().prepare("UPDATE assistants SET user_id = ? WHERE id = ?").run(f.owner.id, extra.assistantId);
    setClientAccess(f.owner, f.clientId, extra.assistantId, ["inbox"]);
    expect(perms(extra.assistantId, f.clientId)).toEqual(["inbox"]);
  });

  it("can't grant access to strangers, other agencies' assistants, or the owner", async () => {
    const f = await withClient();
    const other = agency();
    const stranger = makeUser();
    expect(await status(() => setClientAccess(f.owner, stranger.id, f.assistantId, ["inbox"]))).toBe(404);
    expect(await status(() => setClientAccess(f.owner, f.clientId, other.assistantId, ["inbox"]))).toBe(404);
    expect(await status(() => setClientAccess(f.owner, f.owner.id, f.assistantId, ["inbox"]))).toBe(400);
  });

  it("removes a client from this agency only", async () => {
    const f = await withClient();
    const other = agency();
    grant(user(f.clientId), other.assistantId, ["inbox"]);
    removeClient(f.owner, f.clientId);
    expect(perms(f.assistantId, f.clientId)).toEqual([]);
    expect(perms(other.assistantId, f.clientId)).toEqual(["inbox"]);
    expect(await status(() => removeClient(f.owner, f.clientId))).toBe(404);
  });

  it("doesn't let one agency revoke another's invite", async () => {
    const f = agency();
    const other = agency();
    const inv = createInvite(f.owner, { email: "z@x.example", assistantIds: [f.assistantId], permissions: ["inbox"] }, APP);
    expect(await status(() => revokeInvite(other.owner, inv.id))).toBe(404);
    expect(viewInvite(tokenOf(inv.url))?.status).toBe("valid");
  });
});

describe("listAssistantsFor", () => {
  it("shows clients only what's shared, with who manages it", async () => {
    const f = agency();
    seed(); // someone else's assistant
    const inv = createInvite(f.owner, { email: "list@x.example", assistantIds: [f.assistantId], permissions: ["inbox"] }, APP);
    const clientId = await createClientFromInvite(tokenOf(inv.url), { name: "L", password: "password123" });
    const list = listAssistantsFor(user(clientId));
    expect(list.map((a) => a.id)).toEqual([f.assistantId]);
    expect(list[0]).toMatchObject({ shared: true, owner_name: f.owner.name, permissions: ["inbox"] });
  });

  it("shows owners their own assistants, not shared", () => {
    const f = agency();
    const list = listAssistantsFor(f.owner);
    expect(list.map((a) => [a.id, a.shared])).toEqual([[f.assistantId, false]]);
  });
});
