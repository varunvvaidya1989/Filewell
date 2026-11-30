/** Business details (About screen + prompt) and the widget's chat history list. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { db, now, type User } from "@/lib/db";
import { newId } from "@/lib/ids";
import { businessPrompt, directionsHref, hasBusiness, mailHref, parseBusiness, telHref, webHref, EMPTY_BUSINESS } from "@/lib/business";
import { seed } from "./helpers";

let signedIn: User | null = null;
vi.mock("@/lib/auth", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth")>();
  return { ...actual, currentUser: async () => signedIn };
});

const businessRoute = await import("@/app/api/assistants/[id]/business/route");
const historyRoute = await import("@/app/api/widget/[key]/conversations/route");

beforeEach(() => {
  signedIn = null;
});

describe("business helpers", () => {
  it("parses stored JSON defensively", () => {
    expect(parseBusiness(null)).toEqual(EMPTY_BUSINESS);
    expect(parseBusiness("not json")).toEqual(EMPTY_BUSINESS);
    expect(parseBusiness(JSON.stringify({ phone: " +91 98765 43210 ", evil: "x", about: 42 }))).toEqual({ ...EMPTY_BUSINESS, phone: "+91 98765 43210" });
    expect(hasBusiness(EMPTY_BUSINESS)).toBe(false);
    expect(hasBusiness({ ...EMPTY_BUSINESS, hours: "9–5" })).toBe(true);
  });

  it("builds only safe links", () => {
    expect(telHref("+91 98765-43210")).toBe("tel:+919876543210");
    expect(telHref("call us")).toBeNull();
    expect(mailHref("hello@clinic.in")).toBe("mailto:hello@clinic.in");
    expect(mailHref("not an email")).toBeNull();
    expect(webHref("bloomdental.in")).toBe("https://bloomdental.in/");
    expect(webHref("javascript:alert(1)")).toBeNull();
    expect(webHref("data:text/html,hi")).toBeNull();
    expect(directionsHref({ maps_url: "", address: "12 MG Road, Bengaluru" })).toBe(
      "https://www.google.com/maps/search/?api=1&query=12%20MG%20Road%2C%20Bengaluru",
    );
    expect(directionsHref({ maps_url: "https://maps.app.goo.gl/abc", address: "x" })).toBe("https://maps.app.goo.gl/abc");
  });

  it("adds only filled-in details to the prompt", () => {
    expect(businessPrompt(EMPTY_BUSINESS, "Bloom")).toBe("");
    const p = businessPrompt({ ...EMPTY_BUSINESS, phone: "+91 80 4123 4567", hours: "Mon–Sat 9–7" }, "Bloom");
    expect(p).toContain("Phone: +91 80 4123 4567");
    expect(p).toContain("Opening hours: Mon–Sat 9–7");
    expect(p).not.toContain("Email:");
  });
});

async function put(id: string, body: unknown) {
  const res = await businessRoute.PUT(new Request("http://test.local/x", { method: "PUT", body: JSON.stringify(body), headers: { "content-type": "application/json" } }), {
    params: Promise.resolve({ id }),
  });
  return { status: res.status, data: (await res.json()) as { error?: string } };
}

describe("PUT business details", () => {
  it("saves trimmed details", async () => {
    const f = seed();
    signedIn = f.owner;
    const r = await put(f.assistantId, { phone: " +91 80 4123 4567 ", website: "bloomdental.in", hours: "Mon–Sat 9–7" });
    expect(r.status).toBe(200);
    const row = db().prepare("SELECT business_profile FROM assistants WHERE id = ?").get(f.assistantId) as { business_profile: string };
    expect(parseBusiness(row.business_profile)).toMatchObject({ phone: "+91 80 4123 4567", website: "bloomdental.in", hours: "Mon–Sat 9–7", email: "" });
  });

  it("rejects bad phone, email and links", async () => {
    const f = seed();
    signedIn = f.owner;
    expect((await put(f.assistantId, { phone: "call me" })).status).toBe(400);
    expect((await put(f.assistantId, { email: "nope" })).status).toBe(400);
    expect((await put(f.assistantId, { maps_url: "javascript:alert(1)" })).status).toBe(400);
    expect((await put(f.assistantId, { about: "x".repeat(601) })).status).toBe(400);
  });
});

function widgetConversation(assistantId: string, visitorId: string, title: string, source = "widget", withMessage = true) {
  const id = newId("cnv");
  db()
    .prepare("INSERT INTO conversations (id, assistant_id, source, visitor_id, title, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .run(id, assistantId, source, visitorId, title, now(), now());
  if (withMessage) db().prepare("INSERT INTO messages (id, conversation_id, role, content, created_at) VALUES (?, ?, 'user', ?, ?)").run(newId("msg"), id, title, now());
  return id;
}

async function history(key: string, visitorId: string) {
  const res = await historyRoute.GET(new Request(`http://test.local/x?visitorId=${visitorId}`), { params: Promise.resolve({ key }) });
  return { status: res.status, data: (await res.json()) as { conversations?: { id: string; title: string }[] } };
}

describe("widget chat history", () => {
  it("lists only this visitor's non-empty widget chats", async () => {
    const f = seed();
    const key = (db().prepare("SELECT public_key FROM assistants WHERE id = ?").get(f.assistantId) as { public_key: string }).public_key;
    const mine = widgetConversation(f.assistantId, "visitor-aaaaaaaa", "Do you take Cigna?");
    widgetConversation(f.assistantId, "visitor-bbbbbbbb", "Someone else's chat");
    widgetConversation(f.assistantId, "visitor-aaaaaaaa", "Empty", "widget", false);
    widgetConversation(f.assistantId, "visitor-aaaaaaaa", "WhatsApp chat", "whatsapp");
    const r = await history(key, "visitor-aaaaaaaa");
    expect(r.status).toBe(200);
    expect(r.data.conversations?.map((c) => c.id)).toEqual([mine]);
    expect((await history(key, "short")).data.conversations).toEqual([]);
  });

  it("is unavailable when the widget is switched off", async () => {
    const f = seed();
    const key = (db().prepare("SELECT public_key FROM assistants WHERE id = ?").get(f.assistantId) as { public_key: string }).public_key;
    db().prepare("UPDATE assistants SET widget_enabled = 0 WHERE id = ?").run(f.assistantId);
    expect((await history(key, "visitor-aaaaaaaa")).status).toBe(404);
  });

  it("doesn't leak another assistant's chats", async () => {
    const a = seed();
    const b = seed();
    widgetConversation(b.assistantId, "visitor-shared01", "Chat with B");
    const keyA = (db().prepare("SELECT public_key FROM assistants WHERE id = ?").get(a.assistantId) as { public_key: string }).public_key;
    expect((await history(keyA, "visitor-shared01")).data.conversations).toEqual([]);
  });
});
