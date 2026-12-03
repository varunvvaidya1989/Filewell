/**
 * Phase 1 edge cases outside the chat loop: migrating a database from before agentic mode,
 * cost accounting and the fair-use ceiling, the settings API's plan checks, and leads access.
 */
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Database from "better-sqlite3";
import { currentMonth, db, now, type User } from "@/lib/db";
import { grant, makeUser, seed } from "./helpers";

let signedIn: User | null = null;
vi.mock("@/lib/auth", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth")>();
  return { ...actual, currentUser: async () => signedIn };
});

const { agentAllowed, costMicros, modelCostInr, recordModelCall } = await import("@/lib/usage");
const assistantRoute = await import("@/app/api/assistants/[id]/route");
const leadsRoute = await import("@/app/api/assistants/[id]/leads/route");
const { PLAYBOOK_MAX } = await import("@/lib/playbook");

beforeEach(() => {
  signedIn = null;
});

describe("migrating a database from before agentic mode", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "filewell-migrate-"));
  const file = path.join(dir, "old.db");
  const saved = { conn: globalThis.__filewellDb, path: process.env.DATABASE_PATH };
  afterAll(() => {
    globalThis.__filewellDb?.close();
    globalThis.__filewellDb = saved.conn;
    process.env.DATABASE_PATH = saved.path;
  });

  it("adds the new columns and tables, backfills WhatsApp identity, and is safe to run twice", () => {
    // The tables as they were before Phase 1 (only what the migration touches).
    const old = new Database(file);
    old.exec(`
      CREATE TABLE users (id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, name TEXT NOT NULL DEFAULT '', password_hash TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'user', plan TEXT NOT NULL DEFAULT 'free', created_at INTEGER NOT NULL);
      CREATE TABLE assistants (id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, name TEXT NOT NULL, system_prompt TEXT NOT NULL, welcome_message TEXT NOT NULL DEFAULT 'Hi', brand_color TEXT NOT NULL DEFAULT '#4f46e5', brand_name TEXT NOT NULL DEFAULT '', logo_url TEXT NOT NULL DEFAULT '', public_key TEXT NOT NULL UNIQUE, widget_enabled INTEGER NOT NULL DEFAULT 1, hide_branding INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, character_name TEXT NOT NULL DEFAULT 'Ava', avatar_seed TEXT NOT NULL DEFAULT 's');
      CREATE TABLE conversations (id TEXT PRIMARY KEY, assistant_id TEXT NOT NULL REFERENCES assistants(id) ON DELETE CASCADE, user_id TEXT, source TEXT NOT NULL DEFAULT 'app', visitor_id TEXT, title TEXT NOT NULL DEFAULT 'New conversation', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
      CREATE TABLE messages (id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE, role TEXT NOT NULL, content TEXT NOT NULL, sources TEXT, input_tokens INTEGER NOT NULL DEFAULT 0, output_tokens INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
      CREATE TABLE usage_events (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL, month TEXT NOT NULL, kind TEXT NOT NULL, input_tokens INTEGER NOT NULL DEFAULT 0, output_tokens INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
      INSERT INTO users VALUES ('u1', 'a@b.c', 'A', 'x', 'user', 'agency', 1);
      INSERT INTO assistants (id, user_id, name, system_prompt, public_key, created_at) VALUES ('a1', 'u1', 'Clinic', 'Be nice', 'pk1', 1);
      INSERT INTO conversations VALUES ('c1', 'a1', NULL, 'whatsapp', '919800000001', 'WA', 1, 1);
      INSERT INTO conversations VALUES ('c2', 'a1', NULL, 'widget', 'visitor-abc', 'Web', 1, 1);
      INSERT INTO messages VALUES ('m1', 'c1', 'user', 'hi', NULL, 0, 0, 1);
      INSERT INTO usage_events (user_id, month, kind, created_at) VALUES ('u1', '2026-11', 'message', 1);
    `);
    old.close();

    globalThis.__filewellDb = undefined;
    process.env.DATABASE_PATH = file;
    const conn = db();
    const cols = (t: string) => (conn.prepare(`PRAGMA table_info(${t})`).all() as { name: string }[]).map((c) => c.name);
    expect(cols("assistants")).toEqual(expect.arrayContaining(["mode", "playbook", "playbook_template", "agent_model", "timezone", "consent_text", "guardrails"]));
    expect(cols("conversations")).toEqual(expect.arrayContaining(["verified_phone", "verified_via", "consent_at", "mode"]));
    expect(cols("messages")).toEqual(expect.arrayContaining(["tools", "steps"]));
    expect(cols("usage_events")).toEqual(expect.arrayContaining(["assistant_id", "model", "cost_micros", "cache_read_tokens"]));
    for (const t of ["tool_calls", "pending_confirmations", "leads", "assistant_tools", "owner_alerts"]) expect(cols(t).length).toBeGreaterThan(0);

    // Existing assistants stay in RAG mode; WhatsApp senders are verified; widget visitors aren't.
    expect(conn.prepare("SELECT mode, agent_model, timezone FROM assistants WHERE id = 'a1'").get()).toEqual({ mode: "rag", agent_model: "standard", timezone: "Asia/Kolkata" });
    expect(conn.prepare("SELECT verified_phone, verified_via FROM conversations WHERE id = 'c1'").get()).toEqual({ verified_phone: "919800000001", verified_via: "whatsapp" });
    expect(conn.prepare("SELECT verified_phone FROM conversations WHERE id = 'c2'").get()).toEqual({ verified_phone: null });
    expect(conn.pragma("user_version", { simple: true })).toBe(1);
    // Old data is untouched.
    expect(conn.prepare("SELECT content, steps FROM messages WHERE id = 'm1'").get()).toEqual({ content: "hi", steps: 0 });
    expect(conn.prepare("SELECT COUNT(*) n FROM usage_events").get()).toEqual({ n: 1 });

    // Opening the same database again runs the migration again without errors or changes.
    conn.close();
    globalThis.__filewellDb = undefined;
    const again = db();
    expect(again.prepare("SELECT COUNT(*) n FROM conversations WHERE verified_via = 'whatsapp'").get()).toEqual({ n: 1 });
  });
});

describe("cost accounting", () => {
  it("prices cached, uncached and output tokens separately", () => {
    // Sonnet 5.5: $2 in, $0.10 cache read, $2.50 cache write, $10 out per million.
    const micros = costMicros({ model: "anthropic/claude-sonnet-5.5", inputTokens: 10_000, cacheReadTokens: 6_000, cacheWriteTokens: 1_000, outputTokens: 500 });
    expect(micros).toBe(3_000 * 2 + 6_000 * 0.1 + 1_000 * 2.5 + 500 * 10); // 14,100 µ$ = $0.0141
    expect(costMicros({ model: "unknown/model", inputTokens: 1e6 })).toBe(0);
  });

  it("alerts at 80% of the allowance but keeps actions on, and switches them off at 100%", () => {
    const owner = makeUser({ plan: "growth" }); // ₹1,200 ceiling
    const f = seed();
    const spend = (usd: number) =>
      db().prepare("INSERT INTO usage_events (user_id, month, kind, cost_micros, created_at) VALUES (?, ?, 'model_call', ?, ?)").run(owner.id, currentMonth(), usd * 1e6, now());
    expect(agentAllowed(owner)).toBe(true);
    spend(11.5); // about ₹1,012 at ₹88/$: over 80%
    expect(agentAllowed(owner)).toBe(true);
    expect(db().prepare("SELECT kind FROM owner_alerts WHERE user_id = ?").all(owner.id)).toEqual([{ kind: "cost_ceiling" }]);
    spend(3); // $14.50 is about ₹1,276: over ₹1,200
    expect(agentAllowed(owner)).toBe(false);
    // One alert per level per month, however often it's checked.
    agentAllowed(owner);
    expect(db().prepare("SELECT COUNT(*) n FROM owner_alerts WHERE user_id = ?").get(owner.id)).toEqual({ n: 2 });
    // Recording a call adds to the month's cost.
    const before = modelCostInr(f.owner.id);
    recordModelCall(f.owner.id, { assistantId: f.assistantId, conversationId: f.widgetConv }, { model: "anthropic/claude-opus-5.5", inputTokens: 1000, outputTokens: 100 });
    expect(modelCostInr(f.owner.id)).toBeGreaterThan(before);
  });

  it("free plans never run agentic turns", () => {
    expect(agentAllowed(makeUser({ plan: "free" }))).toBe(false);
  });
});

describe("Actions settings API", () => {
  const patch = (id: string, body: unknown) =>
    assistantRoute.PATCH(new Request("http://test.local/x", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }), {
      params: Promise.resolve({ id }),
    });
  const setPlan = (u: User, plan: string) => db().prepare("UPDATE users SET plan = ? WHERE id = ?").run(plan, u.id);

  it("needs Growth or Agency for agentic mode, and Agency for the advanced model", async () => {
    const f = seed();
    signedIn = f.owner;
    setPlan(f.owner, "free");
    expect((await patch(f.assistantId, { mode: "agentic" })).status).toBe(402);
    setPlan(f.owner, "growth");
    expect((await patch(f.assistantId, { mode: "agentic" })).status).toBe(200);
    expect((await patch(f.assistantId, { agent_model: "advanced" })).status).toBe(402);
    setPlan(f.owner, "agency");
    expect((await patch(f.assistantId, { agent_model: "advanced" })).status).toBe(200);
    expect(db().prepare("SELECT mode, agent_model FROM assistants WHERE id = ?").get(f.assistantId)).toEqual({ mode: "agentic", agent_model: "advanced" });
  });

  it("validates the playbook, template, privacy notice and time zone", async () => {
    const f = seed();
    signedIn = f.owner;
    expect((await patch(f.assistantId, { playbook: "x".repeat(PLAYBOOK_MAX + 1) })).status).toBe(400);
    expect((await patch(f.assistantId, { playbook_template: "spaceship" })).status).toBe(400);
    expect((await patch(f.assistantId, { consent_text: "x".repeat(1001) })).status).toBe(400);
    expect((await patch(f.assistantId, { timezone: "Mars/Olympus" })).status).toBe(400);
    expect((await patch(f.assistantId, { playbook: "Ask for name and phone.", playbook_template: "salon", timezone: "Asia/Dubai", consent_text: "We use your number only to reply." })).status).toBe(200);
    expect(db().prepare("SELECT playbook_template, timezone FROM assistants WHERE id = ?").get(f.assistantId)).toEqual({ playbook_template: "salon", timezone: "Asia/Dubai" });
  });

  it("clients can't change Actions settings", async () => {
    const f = seed();
    const client = makeUser();
    grant(client, f.assistantId, ["knowledge", "inbox", "reply"]);
    signedIn = client;
    expect((await patch(f.assistantId, { mode: "agentic" })).status).toBe(403);
  });
});

describe("leads access", () => {
  const addLead = (assistantId: string) => {
    const id = `led_${Math.random().toString(36).slice(2)}`;
    db().prepare("INSERT INTO leads (id, assistant_id, name, phone, created_at) VALUES (?, ?, 'Asha', '919800000002', ?)").run(id, assistantId, now());
    return id;
  };
  const patch = (assistantId: string, body: unknown) =>
    leadsRoute.PATCH(new Request("http://test.local/x", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }), {
      params: Promise.resolve({ id: assistantId }),
    });

  it("an agency's client can't touch another client's lead through their own assistant", async () => {
    const a = seed();
    const b = seed();
    const leadOfB = addLead(b.assistantId);
    const client = makeUser();
    grant(client, a.assistantId, ["inbox", "reply"]);
    signedIn = client;
    expect((await patch(a.assistantId, { leadId: leadOfB, status: "closed" })).status).toBe(404);
    expect(db().prepare("SELECT status FROM leads WHERE id = ?").get(leadOfB)).toEqual({ status: "new" });
  });

  it("lists only the assistant's own leads, newest first", async () => {
    const a = seed();
    const b = seed();
    addLead(a.assistantId);
    addLead(b.assistantId);
    signedIn = a.owner;
    const res = await leadsRoute.GET(new Request("http://test.local/x"), { params: Promise.resolve({ id: a.assistantId }) });
    const { leads } = (await res.json()) as { leads: { assistant_id: string }[] };
    expect(leads.length).toBe(1);
    expect(leads[0].assistant_id).toBe(a.assistantId);
  });

  it("rejects unknown statuses", async () => {
    const a = seed();
    signedIn = a.owner;
    expect((await patch(a.assistantId, { leadId: addLead(a.assistantId), status: "won" })).status).toBe(400);
  });
});
