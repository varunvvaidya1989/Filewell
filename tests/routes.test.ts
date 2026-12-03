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
const schedulerRoute = await import("@/app/api/assistants/[id]/scheduler/route");
const calendarsRoute = await import("@/app/api/assistants/[id]/scheduler/calendars/route");
const draftRoute = await import("@/app/api/assistants/[id]/scheduler/draft/route");
const connectionsRoute = await import("@/app/api/assistants/[id]/connections/route");
const googleRoute = await import("@/app/api/assistants/[id]/connections/google/route");
const bookingsRoute = await import("@/app/api/assistants/[id]/bookings/route");
const sheetsRoute = await import("@/app/api/assistants/[id]/sheets/route");
const sheetRoute = await import("@/app/api/assistants/[id]/sheets/[mappingId]/route");
const inspectRoute = await import("@/app/api/assistants/[id]/sheets/inspect/route");
const pickerRoute = await import("@/app/api/assistants/[id]/connections/google/picker-token/route");
const shopifyRoute = await import("@/app/api/assistants/[id]/integrations/shopify/route");
const razorpayRoute = await import("@/app/api/assistants/[id]/integrations/razorpay/route");

const EMPTY_SETUP = {
  settings: { min_notice_min: 60, booking_window_days: 30, cancel_window_min: 240, slot_step_min: 15, max_active_per_customer: 2, hold_ttl_min: 10, include_customer_name: false, status: "draft" },
  resources: [],
  services: [],
  hours: [],
  exceptions: [],
};

type Fixture = ReturnType<typeof seed>;

/** A connection with no stored sign-in, so routes never call Google. */
function makeConnection(assistantId: string): string {
  const id = newId("con");
  const t = now();
  db()
    .prepare("INSERT INTO connections (id, assistant_id, provider, label, status, status_changed_at, created_at, updated_at) VALUES (?, ?, 'google', 'Google', 'needs_reconnect', ?, ?, ?)")
    .run(id, assistantId, t, t, t);
  return id;
}

/** A Sheets connection with no stored sign-in (made by `createdBy`), so routes never call Google. */
function makeSheetsConnection(assistantId: string, createdBy: string | null = null): string {
  const id = newId("con");
  const t = now();
  db()
    .prepare("INSERT INTO connections (id, assistant_id, provider, purpose, label, status, status_changed_at, created_by, created_at, updated_at) VALUES (?, ?, 'google', 'sheets', 'Google Sheets', 'needs_reconnect', ?, ?, ?, ?)")
    .run(id, assistantId, t, createdBy, t, t);
  return id;
}

function makeMapping(assistantId: string): string {
  const id = newId("shm");
  const t = now();
  db()
    .prepare(
      `INSERT INTO sheet_mappings (id, assistant_id, connection_id, spreadsheet_id, sheet_title, columns_json, header_fingerprint, created_at, updated_at)
       VALUES (?, ?, ?, 'sheet', 'Orders', '[]', 'x', ?, ?)`,
    )
    .run(id, assistantId, makeSheetsConnection(assistantId), t, t);
  return id;
}

function makeBooking(assistantId: string): string {
  const t = now();
  const res = newId("res"), svc = newId("svc"), id = newId("bkg");
  db().prepare("INSERT INTO sched_resources (id, assistant_id, name, calendar_source, created_at) VALUES (?, ?, 'Chair', 'filewell', ?)").run(res, assistantId, t);
  db().prepare("INSERT INTO sched_services (id, assistant_id, name, duration_min, created_at) VALUES (?, ?, 'Cut', 30, ?)").run(svc, assistantId, t);
  db()
    .prepare(
      "INSERT INTO bookings (id, assistant_id, reference, service_id, resource_id, start_at, end_at, block_start, block_end, status, customer_phone, sync_status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'confirmed', '919876543210', 'not_applicable', ?, ?)",
    )
    .run(id, assistantId, id.slice(-7), svc, res, t + 1e8, t + 1e8 + 1.8e6, t + 1e8, t + 1e8 + 1.8e6, t, t);
  return id;
}

function makeLead(assistantId: string): string {
  const id = newId("led");
  db().prepare("INSERT INTO leads (id, assistant_id, name, phone, created_at) VALUES (?, ?, 'Asha', '919876543210', ?)").run(id, assistantId, now());
  return id;
}
// Routes with more params (e.g. [mappingId]) get them from Case.params.
type Handler = (req: Request, ctx: { params: Promise<{ id: string; mappingId: string }> }) => Promise<Response>;
type Case = {
  name: string;
  need: Permission;
  handler: Handler;
  id: (f: Fixture) => string;
  method?: string;
  query?: string | ((f: Fixture) => string);
  /** A value, or a function of the fixture (e.g. to create a record first). */
  body?: unknown | ((f: Fixture) => unknown);
  /** Route params besides `id`. */
  params?: (f: Fixture) => Record<string, string>;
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
  // Phase 2: booking setup, connections and bookings.
  { name: "GET scheduler", need: "manage", handler: schedulerRoute.GET, id: (f) => f.assistantId },
  { name: "PUT scheduler", need: "manage", handler: schedulerRoute.PUT, id: (f) => f.assistantId, method: "PUT", body: EMPTY_SETUP },
  { name: "GET scheduler calendars", need: "manage", handler: calendarsRoute.GET, id: (f) => f.assistantId, query: (f) => `?connection=${makeConnection(f.assistantId)}` },
  { name: "POST scheduler draft", need: "manage", handler: draftRoute.POST, id: (f) => f.assistantId, method: "POST", body: { calendars: [] } },
  { name: "DELETE scheduler draft", need: "manage", handler: draftRoute.DELETE, id: (f) => f.assistantId, method: "DELETE", query: "?draft=drf_nope" },
  { name: "GET connections", need: "manage", handler: connectionsRoute.GET, id: (f) => f.assistantId },
  { name: "DELETE connection", need: "manage", handler: connectionsRoute.DELETE, id: (f) => f.assistantId, method: "DELETE", query: (f) => `?connection=${makeConnection(f.assistantId)}` },
  { name: "POST connect link", need: "manage", handler: googleRoute.POST, id: (f) => f.assistantId, method: "POST" },
  { name: "GET start Google sign-in", need: "manage", handler: googleRoute.GET, id: (f) => f.assistantId },
  { name: "GET bookings", need: "inbox", handler: bookingsRoute.GET, id: (f) => f.assistantId },
  { name: "PATCH booking", need: "reply", handler: bookingsRoute.PATCH, id: (f) => f.assistantId, method: "PATCH", body: (f: Fixture) => ({ bookingId: makeBooking(f.assistantId), action: "no_show" }) },
  // Phase 3: Sheets records.
  { name: "GET records", need: "manage", handler: sheetsRoute.GET, id: (f) => f.assistantId },
  { name: "POST record sheet", need: "manage", handler: sheetsRoute.POST, id: (f) => f.assistantId, method: "POST", body: {} },
  { name: "PUT record sheet", need: "manage", handler: sheetRoute.PUT, id: (f) => f.assistantId, method: "PUT", body: {}, params: (f) => ({ mappingId: makeMapping(f.assistantId) }) },
  { name: "DELETE record sheet", need: "manage", handler: sheetRoute.DELETE, id: (f) => f.assistantId, method: "DELETE", params: (f) => ({ mappingId: makeMapping(f.assistantId) }) },
  { name: "GET inspect spreadsheet", need: "manage", handler: inspectRoute.GET, id: (f) => f.assistantId, query: (f) => `?connection=${makeSheetsConnection(f.assistantId)}&spreadsheet=bad` },
  { name: "GET picker token", need: "manage", handler: pickerRoute.GET, id: (f) => f.assistantId, query: (f) => `?connection=${makeSheetsConnection(f.assistantId, signedIn?.id ?? null)}` },
  // Phase 4: integrations (Shopify). Bodies fail validation / there's no store, so nothing goes out.
  { name: "GET integrations", need: "manage", handler: shopifyRoute.GET, id: (f) => f.assistantId },
  { name: "POST connect Shopify", need: "manage", handler: shopifyRoute.POST, id: (f) => f.assistantId, method: "POST", body: {} },
  { name: "PUT check Shopify again", need: "manage", handler: shopifyRoute.PUT, id: (f) => f.assistantId, method: "PUT" },
  { name: "PATCH Shopify on/off", need: "manage", handler: shopifyRoute.PATCH, id: (f) => f.assistantId, method: "PATCH", body: { enabled: false } },
  { name: "POST connect Razorpay", need: "manage", handler: razorpayRoute.POST, id: (f) => f.assistantId, method: "POST", body: {} },
  { name: "PUT check Razorpay again", need: "manage", handler: razorpayRoute.PUT, id: (f) => f.assistantId, method: "PUT" },
  { name: "PATCH Razorpay limits", need: "manage", handler: razorpayRoute.PATCH, id: (f) => f.assistantId, method: "PATCH", body: {} },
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
  const query = typeof c.query === "function" ? c.query(f) : c.query || "";
  const res = await c.handler(new Request(`http://test.local/x${query}`, init), { params: Promise.resolve({ id: c.id(f), mappingId: "", ...(c.params?.(f) ?? {}) }) });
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
