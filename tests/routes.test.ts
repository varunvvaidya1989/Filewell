/**
 * Authorization matrix for every API route that acts on an assistant.
 * For each route and each kind of user, the route must either:
 *   - let the request through (any status other than 403/404), or
 *   - refuse it with 403 (has some access, not this permission) or 404 (no access at all).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { db, now, type User } from "@/lib/db";
import { newId } from "@/lib/ids";
import type { Permission } from "@/lib/access";
import { grant, makeUser, seed } from "./helpers";

let signedIn: User | null = null;
vi.mock("@/lib/auth", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth")>();
  return { ...actual, currentUser: async () => signedIn };
});

const assistantRoute = await import("@/app/api/assistants/[id]/route");
const chatRoute = await import("@/app/api/assistants/[id]/chat/route");
const assistantConvsRoute = await import("@/app/api/assistants/[id]/conversations/route");
const assistantDocsRoute = await import("@/app/api/assistants/[id]/documents/route");
const rotateKeyRoute = await import("@/app/api/assistants/[id]/rotate-key/route");
const whatsappRoute = await import("@/app/api/assistants/[id]/whatsapp/route");
const whatsappTestRoute = await import("@/app/api/assistants/[id]/whatsapp/test/route");
const conversationRoute = await import("@/app/api/conversations/[id]/route");
const documentRoute = await import("@/app/api/documents/[id]/route");
const businessRoute = await import("@/app/api/assistants/[id]/business/route");
const leadsRoute = await import("@/app/api/assistants/[id]/leads/route");

type Fixture = ReturnType<typeof seed>;

function makeLead(assistantId: string): string {
  const id = newId("led");
  db().prepare("INSERT INTO leads (id, assistant_id, name, phone, created_at) VALUES (?, ?, 'Asha', '919876543210', ?)").run(id, assistantId, now());
  return id;
}
type Handler = (req: Request, ctx: { params: Promise<{ id: string }> }) => Promise<Response>;
type Case = {
  name: string;
  need: Permission;
  handler: Handler;
  id: (f: Fixture) => string;
  method?: string;
  query?: string;
  /** A value, or a function of the fixture (e.g. to create a record first). */
  body?: unknown | ((f: Fixture) => unknown);
};

const cases: Case[] = [
  { name: "PATCH assistant", need: "manage", handler: assistantRoute.PATCH, id: (f) => f.assistantId, method: "PATCH", body: { name: "Renamed" } },
  { name: "DELETE assistant", need: "manage", handler: assistantRoute.DELETE, id: (f) => f.assistantId, method: "DELETE" },
  { name: "POST rotate-key", need: "manage", handler: rotateKeyRoute.POST, id: (f) => f.assistantId, method: "POST" },
  { name: "PUT whatsapp", need: "manage", handler: whatsappRoute.PUT, id: (f) => f.assistantId, method: "PUT", body: {} },
  { name: "PATCH whatsapp", need: "manage", handler: whatsappRoute.PATCH, id: (f) => f.assistantId, method: "PATCH", body: {} },
  { name: "DELETE whatsapp", need: "manage", handler: whatsappRoute.DELETE, id: (f) => f.assistantId, method: "DELETE" },
  { name: "POST whatsapp test", need: "manage", handler: whatsappTestRoute.POST, id: (f) => f.assistantId, method: "POST", body: { to: "919876543210" } },
  { name: "POST playground chat", need: "knowledge", handler: chatRoute.POST, id: (f) => f.assistantId, method: "POST", body: { message: "hello" } },
  { name: "PUT business details", need: "knowledge", handler: businessRoute.PUT, id: (f) => f.assistantId, method: "PUT", body: { phone: "+91 80 4123 4567" } },
  { name: "GET documents", need: "knowledge", handler: assistantDocsRoute.GET, id: (f) => f.assistantId },
  {
    name: "POST document",
    need: "knowledge",
    handler: assistantDocsRoute.POST,
    id: (f) => f.assistantId,
    method: "POST",
    body: { title: "Hours", text: "We are open Monday to Friday, 9am to 5pm." },
  },
  { name: "GET document", need: "knowledge", handler: documentRoute.GET, id: (f) => f.documentId },
  { name: "DELETE document", need: "knowledge", handler: documentRoute.DELETE, id: (f) => f.documentId, method: "DELETE" },
  { name: "GET playground conversations", need: "knowledge", handler: assistantConvsRoute.GET, id: (f) => f.assistantId, query: "?source=app" },
  { name: "GET widget conversations", need: "inbox", handler: assistantConvsRoute.GET, id: (f) => f.assistantId, query: "?source=widget" },
  { name: "GET playground conversation", need: "knowledge", handler: conversationRoute.GET, id: (f) => f.appConv },
  { name: "PATCH playground conversation", need: "knowledge", handler: conversationRoute.PATCH, id: (f) => f.appConv, method: "PATCH", body: { title: "x" } },
  { name: "DELETE playground conversation", need: "knowledge", handler: conversationRoute.DELETE, id: (f) => f.appConv, method: "DELETE" },
  { name: "GET widget conversation", need: "inbox", handler: conversationRoute.GET, id: (f) => f.widgetConv },
  { name: "GET WhatsApp conversation", need: "inbox", handler: conversationRoute.GET, id: (f) => f.whatsappConv },
  { name: "PATCH widget conversation", need: "manage", handler: conversationRoute.PATCH, id: (f) => f.widgetConv, method: "PATCH", body: { title: "x" } },
  { name: "DELETE WhatsApp conversation", need: "manage", handler: conversationRoute.DELETE, id: (f) => f.whatsappConv, method: "DELETE" },
  { name: "GET leads", need: "inbox", handler: leadsRoute.GET, id: (f) => f.assistantId },
  { name: "PATCH lead", need: "reply", handler: leadsRoute.PATCH, id: (f) => f.assistantId, method: "PATCH", body: (f: Fixture) => ({ leadId: makeLead(f.assistantId), status: "closed" }) },
];

type Who = { label: string; make: (f: Fixture) => User; grants: Permission[] | "owner" | "admin" | "none" };
const people: Who[] = [
  { label: "owner", make: (f) => f.owner, grants: "owner" },
  { label: "admin", make: () => makeUser({ role: "admin" }), grants: "admin" },
  { label: "stranger", make: () => makeUser(), grants: "none" },
  ...(
    [["knowledge"], ["inbox"], ["reply"], ["manage"], ["knowledge", "inbox"]] as Permission[][]
  ).map((g) => ({
    label: `client(${g.join("+")})`,
    grants: g,
    make: (f: Fixture) => {
      const u = makeUser();
      grant(u, f.assistantId, g);
      return u;
    },
  })),
];

// The intended rules, written out independently of src/lib/access.ts so a bug there can't
// make these tests agree with it. Rows: what a client was granted. Columns: what a route needs.
const RULES: Record<string, Record<Permission, boolean>> = {
  knowledge: { knowledge: true, inbox: false, reply: false, manage: false },
  inbox: { knowledge: false, inbox: true, reply: false, manage: false },
  reply: { knowledge: false, inbox: true, reply: true, manage: false },
  manage: { knowledge: true, inbox: true, reply: true, manage: true },
};

function expected(who: Who, need: Permission): "allow" | 403 | 404 {
  if (who.grants === "owner" || who.grants === "admin") return "allow";
  if (who.grants === "none") return 404;
  return who.grants.some((g) => RULES[g][need]) ? "allow" : 403;
}

async function call(c: Case, f: Fixture) {
  const init: RequestInit = { method: c.method || "GET" };
  if (c.body !== undefined) {
    init.body = JSON.stringify(typeof c.body === "function" ? (c.body as (f: Fixture) => unknown)(f) : c.body);
    init.headers = { "content-type": "application/json" };
  }
  const res = await c.handler(new Request(`http://test.local/x${c.query || ""}`, init), { params: Promise.resolve({ id: c.id(f) }) });
  await res.text(); // drain streamed responses (playground chat) before the next test
  return res.status;
}

beforeEach(() => {
  signedIn = null;
});

describe("API authorization", () => {
  for (const c of cases) {
    describe(c.name, () => {
      for (const who of people) {
        const want = expected(who, c.need);
        it(`${who.label} → ${want === "allow" ? "allowed" : want}`, async () => {
          const f = seed();
          signedIn = who.make(f);
          const status = await call(c, f);
          if (want === "allow") expect([403, 404], `got ${status}`).not.toContain(status);
          else expect(status).toBe(want);
        });
      }
    });
  }

  it("rejects signed-out requests with 401", async () => {
    const f = seed();
    signedIn = null;
    expect(await call(cases[0], f)).toBe(401);
  });

  it("hides playground chats from inbox-only clients in the conversation list", async () => {
    const f = seed();
    const client = makeUser();
    grant(client, f.assistantId, ["inbox"]);
    signedIn = client;
    const res = await assistantConvsRoute.GET(new Request("http://test.local/x?source=all"), { params: Promise.resolve({ id: f.assistantId }) });
    const { conversations } = (await res.json()) as { conversations: { source: string }[] };
    expect(conversations.map((c) => c.source).sort()).toEqual(["whatsapp", "widget"]);
  });

  it("uses the owner's plan, not the editor's, for removing branding", async () => {
    const f = seed(); // owner is on the Agency plan
    const client = makeUser(); // client is on Free
    grant(client, f.assistantId, ["manage"]);
    signedIn = client;
    const res = await assistantRoute.PATCH(
      new Request("http://test.local/x", { method: "PATCH", body: JSON.stringify({ hide_branding: true }), headers: { "content-type": "application/json" } }),
      { params: Promise.resolve({ id: f.assistantId }) },
    );
    expect(res.status).toBe(200);
  });
});
