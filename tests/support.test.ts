import { beforeEach, describe, expect, it, vi } from "vitest";
import { db, type User } from "@/lib/db";
import { makeUser, seed } from "./helpers";

let signedIn: User | null = null;
vi.mock("@/lib/auth", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/auth")>()), currentUser: async () => signedIn }));

const { listTickets, listAllTickets, unreadTickets, openTicketCount, ticketMessages, getTicket, markSeen } = await import("@/lib/support-store");
const { GRIEVANCE_DAYS } = await import("@/lib/support");
const ticketsRoute = await import("@/app/api/support/route");
const ticketRoute = await import("@/app/api/support/[id]/route");
const repliesRoute = await import("@/app/api/support/[id]/replies/route");

const req = (method: string, body?: unknown) =>
  new Request("http://test.local/api/support", { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
const ctx = <P,>(p: P) => ({ params: Promise.resolve(p) });
const user = (id: string) => db().prepare("SELECT * FROM users WHERE id = ?").get(id) as User;
const admin = () => user(makeUser({ role: "admin" }).id);

async function open(body: Record<string, unknown>) {
  const res = await ticketsRoute.POST(req("POST", body), ctx({}));
  return { status: res.status, body: (await res.json()) as { ticket?: { id: string; number: number; status: string }; error?: string; field?: string } };
}
const reply = async (id: string, body: Record<string, unknown>) => (await repliesRoute.POST(req("POST", body), ctx({ id }))).status;
const setStatus = async (id: string, status: string) => (await ticketRoute.PATCH(req("PATCH", { status }), ctx({ id }))).status;

const QUESTION = { category: "question", subject: "Widget not loading", message: "The widget stopped loading on our client's site today." };

beforeEach(() => {
  signedIn = null;
});

describe("opening a request", () => {
  it("creates it with a reference number and an automatic acknowledgement", async () => {
    signedIn = makeUser();
    const { status, body } = await open(QUESTION);
    expect(status).toBe(201);
    const t = body.ticket!;
    expect(t.status).toBe("open");
    expect(t.number).toBeGreaterThan(1000);
    const msgs = ticketMessages(t.id);
    expect(msgs.map((m) => [m.from_staff, m.author_id === null])).toEqual([
      [0, false],
      [1, true],
    ]);
    expect(msgs[1].body).toContain(`HH-${t.number}`);
    // The acknowledgement doesn't count as an unread reply.
    expect(unreadTickets(signedIn.id)).toBe(0);
  });

  it("numbers requests one after another", async () => {
    signedIn = makeUser();
    const a = (await open(QUESTION)).body.ticket!.number;
    const b = (await open({ ...QUESTION, subject: "Another one" })).body.ticket!.number;
    expect(b).toBe(a + 1);
  });

  it("gives grievances the formal acknowledgement and a 15-day deadline", async () => {
    signedIn = makeUser();
    const { body } = await open({ category: "grievance", subject: "Data request ignored", message: "I asked for my data to be deleted last month and heard nothing." });
    const ack = ticketMessages(body.ticket!.id)[1].body;
    expect(ack).toContain("registered as HH-");
    expect(ack).toContain("This message is our acknowledgement");
    expect(ack).toContain(`within ${GRIEVANCE_DAYS} days`);
  });

  it("keeps a rating only on feedback", async () => {
    signedIn = makeUser();
    const fb = (await open({ category: "feedback", subject: "Love it", message: "The new branding import saved me an hour.", rating: 5 })).body.ticket!;
    const q = (await open({ ...QUESTION, rating: 2 })).body.ticket!;
    expect(getTicket(fb.id)!.rating).toBe(5);
    expect(getTicket(q.id)!.rating).toBeNull();
  });

  it("links an assistant only if it's the agency's own", async () => {
    const { owner, assistantId } = seed();
    signedIn = owner;
    expect((await open({ ...QUESTION, assistant_id: assistantId })).status).toBe(201);
    signedIn = makeUser();
    const res = await open({ ...QUESTION, assistant_id: assistantId });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("Choose one of your own assistants");
  });

  it("checks the input and says which field is wrong", async () => {
    signedIn = makeUser();
    expect((await open({ ...QUESTION, category: "spam" })).body.field).toBe("category");
    expect((await open({ ...QUESTION, message: "help" })).body.field).toBe("message");
    expect((await open({ ...QUESTION, subject: "" })).body.field).toBe("subject");
  });

  it("is for agency owners only, and rate limited", async () => {
    expect((await open(QUESTION)).status).toBe(401);
    const c = makeUser();
    db().prepare("UPDATE users SET account_type = 'client' WHERE id = ?").run(c.id);
    signedIn = user(c.id);
    expect((await open(QUESTION)).status).toBe(403);
    signedIn = makeUser();
    for (let i = 0; i < 6; i++) expect((await open(QUESTION)).status).toBe(201);
    expect((await open(QUESTION)).status).toBe(429);
  });
});

describe("the conversation", () => {
  it("staff replies hand it to the customer, show as unread, and clear when read", async () => {
    const owner = makeUser();
    signedIn = owner;
    const id = (await open(QUESTION)).body.ticket!.id;
    expect(openTicketCount()).toBeGreaterThan(0);

    await new Promise((r) => setTimeout(r, 2));
    signedIn = admin();
    expect(await reply(id, { body: "Can you share the site address?" })).toBe(201);
    expect(getTicket(id)!.status).toBe("answered");
    expect(unreadTickets(owner.id)).toBe(1);
    expect(listTickets(owner.id)[0].unread).toBe(1);

    markSeen(getTicket(id)!, false);
    expect(unreadTickets(owner.id)).toBe(0);

    signedIn = owner;
    expect(await reply(id, { body: "It's acme.example" })).toBe(201);
    expect(getTicket(id)!.status).toBe("open");
    expect(ticketMessages(id).map((m) => m.from_staff)).toEqual([0, 1, 1, 0]);
  });

  it("customers can resolve their own request, and a reply reopens it", async () => {
    signedIn = makeUser();
    const id = (await open(QUESTION)).body.ticket!.id;
    expect(await setStatus(id, "resolved")).toBe(200);
    expect(getTicket(id)).toMatchObject({ status: "resolved", resolved_at: expect.any(Number) });
    expect(await setStatus(id, "open")).toBe(403);
    expect(await reply(id, { body: "Actually it broke again." })).toBe(201);
    expect(getTicket(id)).toMatchObject({ status: "open", resolved_at: null });
  });

  it("staff can reply and resolve in one step", async () => {
    signedIn = makeUser();
    const id = (await open(QUESTION)).body.ticket!.id;
    signedIn = admin();
    expect(await reply(id, { body: "Fixed on our side.", status: "resolved" })).toBe(201);
    expect(getTicket(id)!.status).toBe("resolved");
    expect(await setStatus(id, "open")).toBe(200);
  });

  it("other agencies can't see, reply to or close someone's request", async () => {
    signedIn = makeUser();
    const id = (await open(QUESTION)).body.ticket!.id;
    signedIn = makeUser();
    expect(await reply(id, { body: "hi" })).toBe(404);
    expect(await setStatus(id, "resolved")).toBe(404);
    expect(listTickets(signedIn.id)).toEqual([]);
  });
});

describe("staff list", () => {
  it("filters by status and type, with overdue grievances first", async () => {
    signedIn = makeUser();
    const q = (await open(QUESTION)).body.ticket!.id;
    const g = (await open({ category: "grievance", subject: "Old complaint", message: "Nobody has replied to my complaint yet." })).body.ticket!.id;
    db().prepare("UPDATE support_tickets SET created_at = ? WHERE id = ?").run(Date.now() - (GRIEVANCE_DAYS + 1) * 86_400_000, g);
    const all = listAllTickets({ status: "open" }).map((t) => t.id);
    expect(all.indexOf(g)).toBe(0);
    expect(all).toContain(q);
    expect(listAllTickets({ category: "grievance", status: "all" }).every((t) => t.category === "grievance")).toBe(true);
    expect(listAllTickets({ status: "resolved" }).map((t) => t.id)).not.toContain(q);
  });
});
