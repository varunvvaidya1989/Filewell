import { beforeEach, describe, expect, it, vi } from "vitest";
import { db, type User } from "@/lib/db";
import { createInvite } from "@/lib/clients";
import { makeUser, seed } from "./helpers";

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

const clientsRoute = await import("@/app/api/clients/route");
const clientRoute = await import("@/app/api/clients/[id]/route");
const inviteRevokeRoute = await import("@/app/api/clients/invites/[id]/route");
const acceptRoute = await import("@/app/api/invites/[token]/accept/route");
const signupRoute = await import("@/app/api/invites/[token]/signup/route");
const assistantsRoute = await import("@/app/api/assistants/route");
const billingCancel = await import("@/app/api/billing/cancel/route");
const billingDetails = await import("@/app/api/billing/details/route");
const billingSubscribe = await import("@/app/api/billing/subscribe/route");
const billingVerify = await import("@/app/api/billing/verify/route");

const user = (id: string) => db().prepare("SELECT * FROM users WHERE id = ?").get(id) as User;
const req = (method: string, body?: unknown, ip = `10.0.0.${Math.floor(Math.random() * 250)}`) =>
  new Request("http://test.local/x", {
    method,
    headers: { "content-type": "application/json", "x-forwarded-for": ip },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const params = <T,>(p: T) => ({ params: Promise.resolve(p) });

function clientAccount() {
  const u = makeUser();
  db().prepare("UPDATE users SET account_type = 'client' WHERE id = ?").run(u.id);
  return user(u.id);
}

beforeEach(() => {
  signedIn = null;
  sessions.length = 0;
});

describe("owner-only endpoints refuse client accounts", () => {
  const ownerOnly: [string, () => Promise<Response>][] = [
    ["GET /api/clients", () => clientsRoute.GET(req("GET"), params({}))],
    ["POST /api/clients", () => clientsRoute.POST(req("POST", { email: "a@b.example", assistantIds: ["x"], permissions: ["inbox"] }), params({}))],
    ["PATCH /api/clients/:id", () => clientRoute.PATCH(req("PATCH", { assistantId: "x", permissions: [] }), params({ id: "usr_x" }))],
    ["DELETE /api/clients/:id", () => clientRoute.DELETE(req("DELETE"), params({ id: "usr_x" }))],
    ["DELETE /api/clients/invites/:id", () => inviteRevokeRoute.DELETE(req("DELETE"), params({ id: "inv_x" }))],
    ["POST /api/assistants", () => assistantsRoute.POST(req("POST", { name: "Mine now" }), params({}))],
    ["POST /api/billing/subscribe", () => billingSubscribe.POST(req("POST", { plan: "growth", cycle: "monthly" }), params({}))],
    ["POST /api/billing/verify", () => billingVerify.POST(req("POST", {}), params({}))],
    ["POST /api/billing/cancel", () => billingCancel.POST(req("POST"), params({}))],
    ["PATCH /api/billing/details", () => billingDetails.PATCH(req("PATCH", {}), params({}))],
  ];
  for (const [name, call] of ownerOnly)
    it(`${name} → 403`, async () => {
      signedIn = clientAccount();
      expect((await call()).status).toBe(403);
    });

  it("signed-out requests get 401", async () => {
    expect((await clientsRoute.GET(req("GET"), params({}))).status).toBe(401);
  });
});

describe("invite flow over HTTP", () => {
  it("agency creates an invite, a new client signs up and is signed in", async () => {
    const f = seed();
    signedIn = f.owner;
    const res = await clientsRoute.POST(req("POST", { email: "flow@client.example", assistantIds: [f.assistantId], permissions: ["knowledge"] }), params({}));
    expect(res.status).toBe(201);
    const { invite } = (await res.json()) as { invite: { url: string } };
    const token = invite.url.split("/invite/")[1];

    signedIn = null;
    const signup = await signupRoute.POST(req("POST", { name: "Flow", password: "password123" }), params({ token }));
    expect(signup.status).toBe(200);
    expect(sessions).toHaveLength(1);
    const created = user(sessions[0]);
    expect(created).toMatchObject({ email: "flow@client.example", account_type: "client" });

    // The agency now sees them as a client, and the invite is gone from pending.
    signedIn = f.owner;
    const list = (await (await clientsRoute.GET(req("GET"), params({}))).json()) as { clients: { id: string }[]; invites: unknown[]; seats: { used: number } };
    expect(list.clients.map((c) => c.id)).toEqual([created.id]);
    expect(list.invites).toHaveLength(0);
    expect(list.seats.used).toBe(1);

    // And the client sees only that assistant.
    signedIn = created;
    const mine = (await (await assistantsRoute.GET(req("GET"), params({}))).json()) as { assistants: { id: string }[] };
    expect(mine.assistants.map((a) => a.id)).toEqual([f.assistantId]);
  });

  it("signup validates the password", async () => {
    const f = seed();
    const inv = createInvite(f.owner, { email: "pw@client.example", assistantIds: [f.assistantId], permissions: ["inbox"] }, "http://x");
    const res = await signupRoute.POST(req("POST", { name: "P", password: "short" }), params({ token: inv.url.split("/invite/")[1] }));
    expect(res.status).toBe(400);
  });

  it("accept needs a signed-in user with the invited email", async () => {
    const f = seed();
    const existing = makeUser();
    const inv = createInvite(f.owner, { email: existing.email, assistantIds: [f.assistantId], permissions: ["inbox"] }, "http://x");
    const token = inv.url.split("/invite/")[1];
    expect((await acceptRoute.POST(req("POST"), params({ token }))).status).toBe(401);
    signedIn = makeUser();
    expect((await acceptRoute.POST(req("POST"), params({ token }))).status).toBe(403);
    signedIn = existing;
    expect((await acceptRoute.POST(req("POST"), params({ token }))).status).toBe(200);
    expect((await acceptRoute.POST(req("POST"), params({ token }))).status).toBe(410);
  });

  it("rate-limits repeated attempts from one address", async () => {
    let last = 0;
    for (let i = 0; i < 22; i++) last = (await signupRoute.POST(req("POST", { name: "X", password: "password123" }, "203.0.113.9"), params({ token: "guess" }))).status;
    expect(last).toBe(429);
  });
});
