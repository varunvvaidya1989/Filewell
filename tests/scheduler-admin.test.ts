/** Google sign-in (state, PKCE, connect links), and saving the booking setup from the dashboard. */
import crypto from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db, type User } from "@/lib/db";
import { HttpError } from "@/lib/api";
import { saveGoogleConnection } from "@/lib/connections";
import { beginGoogleSignIn, createConnectLink, findConnectLink, finishGoogleSignIn } from "@/lib/google-signin";
import { saveSetup, schedulerSetup, type SetupInput } from "@/lib/scheduler-admin";
import { makeUser, seed } from "./helpers";

process.env.ENCRYPTION_KEYS = JSON.stringify({ k1: crypto.randomBytes(32).toString("base64") });
process.env.GOOGLE_CLIENT_ID = "cid";
process.env.GOOGLE_CLIENT_SECRET = "csecret";

let signedIn: User | null = null;
vi.mock("@/lib/auth", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth")>();
  return { ...actual, currentUser: async () => signedIn };
});
const googleRoute = await import("@/app/api/assistants/[id]/connections/google/route");
const callbackRoute = await import("@/app/api/connections/google/callback/route");
const schedulerRoute = await import("@/app/api/assistants/[id]/scheduler/route");

let tokenBodies: URLSearchParams[] = [];
beforeEach(() => {
  tokenBodies = [];
  signedIn = null;
  const idToken = `x.${Buffer.from(JSON.stringify({ email: "dr@clinic.in" })).toString("base64url")}.y`;
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    if (String(url).includes("oauth2.googleapis.com/token")) {
      tokenBodies.push(new URLSearchParams(String(init.body)));
      return new Response(JSON.stringify({ access_token: "at", refresh_token: "rt", expires_in: 3600, scope: "calendar", id_token: idToken }), { status: 200 });
    }
    return new Response("{}", { status: 404 });
  });
});
afterEach(() => vi.unstubAllGlobals());

const stateOf = (url: string) => new URL(url).searchParams.get("state")!;

describe("Google sign-in", () => {
  it("the start route redirects to Google with PKCE and a single-use state", async () => {
    const f = seed();
    signedIn = f.owner;
    const res = await googleRoute.GET(new Request("http://t/x"), { params: Promise.resolve({ id: f.assistantId }) });
    expect(res.status).toBe(307);
    const u = new URL(res.headers.get("location")!);
    expect(u.host).toBe("accounts.google.com");
    expect(u.searchParams.get("code_challenge_method")).toBe("S256");
    expect(u.searchParams.get("access_type")).toBe("offline");
    expect(u.searchParams.get("scope")).toContain("calendar.freebusy");
    expect(db().prepare("SELECT assistant_id, user_id FROM oauth_states WHERE id = ?").get(u.searchParams.get("state"))).toEqual({ assistant_id: f.assistantId, user_id: f.owner.id });
  });

  it("finishing sends the PKCE verifier, saves the connection for that assistant, and queues a health check", async () => {
    const f = seed();
    const url = beginGoogleSignIn({ assistantId: f.assistantId, userId: f.owner.id, returnTo: "/app/x" });
    const challenge = new URL(url).searchParams.get("code_challenge")!;
    const r = await finishGoogleSignIn({ state: stateOf(url), code: "c1", currentUserId: f.owner.id });
    expect(r.returnTo).toBe("/app/x");
    expect(r.connection).toMatchObject({ assistant_id: f.assistantId, account_label: "dr@clinic.in", status: "connected" });
    const verifier = tokenBodies[0].get("code_verifier")!;
    expect(crypto.createHash("sha256").update(verifier).digest("base64url")).toBe(challenge);
    expect(db().prepare("SELECT kind FROM jobs WHERE dedupe_key = ?").get(`health:${r.connection.id}`)).toEqual({ kind: "health_check" });
  });

  it("a state works once", async () => {
    const f = seed();
    const url = beginGoogleSignIn({ assistantId: f.assistantId, userId: f.owner.id, returnTo: "/" });
    await finishGoogleSignIn({ state: stateOf(url), code: "c", currentUserId: f.owner.id });
    await expect(finishGoogleSignIn({ state: stateOf(url), code: "c", currentUserId: f.owner.id })).rejects.toThrow(/expired/);
  });

  it("an expired state is refused", async () => {
    const f = seed();
    const url = beginGoogleSignIn({ assistantId: f.assistantId, userId: f.owner.id, returnTo: "/" });
    db().prepare("UPDATE oauth_states SET expires_at = 0 WHERE id = ?").run(stateOf(url));
    await expect(finishGoogleSignIn({ state: stateOf(url), code: "c", currentUserId: f.owner.id })).rejects.toThrow(/expired/);
  });

  it("someone else can't finish a sign-in started from the dashboard", async () => {
    const f = seed();
    const url = beginGoogleSignIn({ assistantId: f.assistantId, userId: f.owner.id, returnTo: "/" });
    await expect(finishGoogleSignIn({ state: stateOf(url), code: "c", currentUserId: makeUser().id })).rejects.toThrow(/same account/);
    expect(tokenBodies).toHaveLength(0);
  });

  it("the callback route shows errors on the done page and never follows an outside return URL", async () => {
    const bad = await callbackRoute.GET(new Request("http://t/cb?state=ost_nope&code=c"));
    expect(bad.headers.get("location")).toMatch(/\/connect\/done\?error=/);
    const f = seed();
    signedIn = f.owner;
    const url = beginGoogleSignIn({ assistantId: f.assistantId, userId: f.owner.id, returnTo: "//evil.example/steal" });
    const res = await callbackRoute.GET(new Request(`http://t/cb?state=${stateOf(url)}&code=c`));
    expect(new URL(res.headers.get("location")!).pathname).toBe("/connect/done");
    const denied = await callbackRoute.GET(new Request("http://t/cb?error=access_denied&state=x"));
    expect(decodeURIComponent(denied.headers.get("location")!)).toContain("wasn't allowed");
  });

  it("a connect link lets a client connect one assistant, once", async () => {
    const f = seed();
    const { token } = createConnectLink(f.assistantId, f.owner.id);
    expect(db().prepare("SELECT token_hash FROM connect_links").all()).not.toContainEqual({ token_hash: token });
    const link = findConnectLink(token)!;
    expect(link.assistant_id).toBe(f.assistantId);
    const url = beginGoogleSignIn({ assistantId: link.assistant_id, userId: null, connectLinkId: link.id, returnTo: "/connect/done" });
    const r = await finishGoogleSignIn({ state: stateOf(url), code: "c", currentUserId: null });
    expect(r.connection.assistant_id).toBe(f.assistantId);
    expect(findConnectLink(token)).toBeNull();
    // A second sign-in started from the same (now used) link fails.
    const again = beginGoogleSignIn({ assistantId: link.assistant_id, userId: null, connectLinkId: link.id, returnTo: "/connect/done" });
    await expect(finishGoogleSignIn({ state: stateOf(again), code: "c", currentUserId: null })).rejects.toThrow(/already used/);
  });

  it("bad and expired connect links aren't found", () => {
    const f = seed();
    const { token } = createConnectLink(f.assistantId, f.owner.id);
    db().prepare("UPDATE connect_links SET expires_at = 0").run();
    expect(findConnectLink(token)).toBeNull();
    expect(findConnectLink("short")).toBeNull();
    expect(findConnectLink("../../etc/passwd-aaaaaaaaaaaaaaaaaaaa")).toBeNull();
  });
});

describe("saving the booking setup", () => {
  const base = (over: Partial<SetupInput> = {}): SetupInput => ({
    settings: { min_notice_min: 60, booking_window_days: 30, cancel_window_min: 240, slot_step_min: 15, max_active_per_customer: 2, hold_ttl_min: 10, include_customer_name: false, status: "draft" },
    resources: [{ key: "new-1", name: "Chair 1", kind: "staff", calendar_source: "filewell", connection_id: null, calendar_id: null, public_name: null, active: true }],
    services: [
      { key: "new-s", name: "Haircut", aliases: ["baal katwana"], duration_min: 30, buffer_before_min: 0, buffer_after_min: 5, price_text: "₹300", bookable_online: true, active: true, resource_keys: ["new-1"] },
    ],
    hours: [{ resource_key: null, weekday: 1, open: "10:00", close: "18:00" }],
    exceptions: [{ resource_key: "new-1", date_from: "2026-12-25", date_to: "2026-12-25", open: null, close: null, note: "Leave" }],
    ...over,
  });

  it("creates the setup, linking new resources by key", () => {
    const f = seed();
    saveSetup(f.assistantId, { ...base(), settings: { ...base().settings, status: "active" } });
    const s = schedulerSetup(f.assistantId);
    expect(s.settings.status).toBe("active");
    expect(s.services[0]).toMatchObject({ name: "Haircut", aliases: ["baal katwana"], resource_ids: [s.resources[0].id] });
    expect(s.hours[0]).toMatchObject({ weekday: 1, open: "10:00", close: "18:00", resource_id: null });
    expect(s.exceptions[0]).toMatchObject({ resource_id: s.resources[0].id, open_min: null });
  });

  it("updates rows in place and switches off (never deletes) removed ones", () => {
    const f = seed();
    saveSetup(f.assistantId, base());
    const s1 = schedulerSetup(f.assistantId);
    const resKey = s1.resources[0].id;
    const svcKey = s1.services[0].id;
    saveSetup(
      f.assistantId,
      base({
        resources: [{ key: resKey, name: "Chair One", kind: "staff", calendar_source: "filewell", connection_id: null, calendar_id: null, public_name: "Priya", active: true }],
        services: [{ key: svcKey, name: "Haircut", aliases: [], duration_min: 45, buffer_before_min: 0, buffer_after_min: 0, price_text: null, bookable_online: true, active: false, resource_keys: [] }],
      }),
    );
    const s2 = schedulerSetup(f.assistantId);
    expect(s2.resources).toHaveLength(1);
    expect(s2.resources[0]).toMatchObject({ id: resKey, name: "Chair One", public_name: "Priya" });
    expect(s2.services[0]).toMatchObject({ id: svcKey, active: 0, duration_min: 45 });
  });

  it("an id from another assistant is treated as new, not updated", () => {
    const a = seed(), b = seed();
    saveSetup(a.assistantId, base());
    const foreign = schedulerSetup(a.assistantId).resources[0].id;
    saveSetup(b.assistantId, base({ resources: [{ key: foreign, name: "Hijack", kind: "staff", calendar_source: "filewell", connection_id: null, calendar_id: null, public_name: null, active: true }] }));
    expect(schedulerSetup(a.assistantId).resources[0].name).toBe("Chair 1");
    expect(schedulerSetup(b.assistantId).resources[0].id).not.toBe(foreign);
  });

  it("a calendar must come from this assistant's own Google connection", () => {
    const a = seed(), b = seed();
    const theirs = saveGoogleConnection({ assistantId: a.assistantId, userId: null, email: "a@x.in", tokens: { access_token: "x", refresh_token: "y", expires_in: 3600 } });
    const input = base({ resources: [{ key: "new-1", name: "Dr", kind: "staff", calendar_source: "google", connection_id: theirs.id, calendar_id: "a@x.in", public_name: null, active: true }] });
    expect(() => saveSetup(b.assistantId, input)).toThrow(HttpError);
    expect(() => saveSetup(a.assistantId, input)).not.toThrow();
  });

  it("booking can't be turned on without a service, a resource and hours", () => {
    const f = seed();
    expect(() => saveSetup(f.assistantId, base({ hours: [], settings: { ...base().settings, status: "active" } }))).toThrow(/opening hours/);
    expect(() => saveSetup(f.assistantId, base({ services: [], settings: { ...base().settings, status: "active" } }))).toThrow(/service/);
  });

  it("rejects impossible hours and exceptions", () => {
    const f = seed();
    expect(() => saveSetup(f.assistantId, base({ hours: [{ resource_key: null, weekday: 1, open: "18:00", close: "10:00" }] }))).toThrow(/after opening/);
    expect(() => saveSetup(f.assistantId, base({ exceptions: [{ resource_key: null, date_from: "2026-12-26", date_to: "2026-12-25", open: null, close: null, note: null }] }))).toThrow(/ends before/);
    expect(() => saveSetup(f.assistantId, base({ exceptions: [{ resource_key: null, date_from: "2026-12-25", date_to: "2026-12-25", open: "10:00", close: null, note: null }] }))).toThrow(/both times/);
  });

  it("turning booking on needs a plan with Actions (402 on Free)", async () => {
    const f = seed();
    db().prepare("UPDATE users SET plan = 'free' WHERE id = ?").run(f.owner.id);
    signedIn = { ...f.owner, plan: "free" };
    const body = { ...base(), settings: { ...base().settings, status: "active" } };
    const res = await schedulerRoute.PUT(new Request("http://t/x", { method: "PUT", body: JSON.stringify(body) }), { params: Promise.resolve({ id: f.assistantId }) });
    expect(res.status).toBe(402);
    const draftSave = await schedulerRoute.PUT(new Request("http://t/x", { method: "PUT", body: JSON.stringify(base()) }), { params: Promise.resolve({ id: f.assistantId }) });
    expect(draftSave.status).toBe(200);
  });
});
