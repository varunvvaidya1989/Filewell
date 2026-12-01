import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";

declare global {
  // eslint-disable-next-line no-var
  var __filewellDb: Database.Database | undefined;
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL DEFAULT '',
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'user',
  plan TEXT NOT NULL DEFAULT 'free',
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS assistants (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  system_prompt TEXT NOT NULL,
  welcome_message TEXT NOT NULL DEFAULT 'Hi! How can I help you today?',
  brand_color TEXT NOT NULL DEFAULT '#4f46e5',
  brand_name TEXT NOT NULL DEFAULT '',
  logo_url TEXT NOT NULL DEFAULT '',
  public_key TEXT NOT NULL UNIQUE,
  widget_enabled INTEGER NOT NULL DEFAULT 1,
  hide_branding INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS documents (
  id TEXT PRIMARY KEY,
  assistant_id TEXT NOT NULL REFERENCES assistants(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  source_type TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'ready',
  error TEXT,
  chars INTEGER NOT NULL DEFAULT 0,
  chunk_count INTEGER NOT NULL DEFAULT 0,
  embedder TEXT NOT NULL DEFAULT 'local',
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS chunks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  assistant_id TEXT NOT NULL,
  idx INTEGER NOT NULL,
  content TEXT NOT NULL,
  embedding BLOB NOT NULL
);
CREATE INDEX IF NOT EXISTS chunks_assistant ON chunks(assistant_id);
CREATE TABLE IF NOT EXISTS conversations (
  id TEXT PRIMARY KEY,
  assistant_id TEXT NOT NULL REFERENCES assistants(id) ON DELETE CASCADE,
  user_id TEXT,
  source TEXT NOT NULL DEFAULT 'app',
  visitor_id TEXT,
  title TEXT NOT NULL DEFAULT 'New conversation',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS conv_assistant ON conversations(assistant_id, updated_at);
CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  role TEXT NOT NULL,
  content TEXT NOT NULL,
  sources TEXT,
  input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS msg_conv ON messages(conversation_id, created_at);
CREATE TABLE IF NOT EXISTS usage_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL,
  month TEXT NOT NULL,
  kind TEXT NOT NULL,
  input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS usage_user_month ON usage_events(user_id, month);
CREATE TABLE IF NOT EXISTS whatsapp_channels (
  assistant_id TEXT PRIMARY KEY REFERENCES assistants(id) ON DELETE CASCADE,
  hook_id TEXT NOT NULL UNIQUE,
  phone_number_id TEXT NOT NULL,
  display_number TEXT NOT NULL DEFAULT '',
  access_token_enc TEXT NOT NULL,
  app_secret_enc TEXT NOT NULL,
  verify_token TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  verified_at INTEGER,
  last_inbound_at INTEGER,
  last_error TEXT,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS whatsapp_seen (
  message_id TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS assistant_access (
  assistant_id TEXT NOT NULL REFERENCES assistants(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  permissions TEXT NOT NULL DEFAULT '',
  invited_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (assistant_id, user_id)
);
CREATE INDEX IF NOT EXISTS access_user ON assistant_access(user_id);
CREATE TABLE IF NOT EXISTS invites (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  assistant_ids TEXT NOT NULL,
  permissions TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  accepted_at INTEGER,
  accepted_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  revoked_at INTEGER
);
CREATE INDEX IF NOT EXISTS invites_owner ON invites(owner_id, created_at);
CREATE TABLE IF NOT EXISTS password_resets (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  used_at INTEGER
);
CREATE INDEX IF NOT EXISTS resets_user ON password_resets(user_id);
CREATE TABLE IF NOT EXISTS prompts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
-- Agentic assistants (docs/design/agentic-assistant.md). Tenant key: assistant_id.
-- Per-assistant tool overrides; tools without a row use their defaults.
CREATE TABLE IF NOT EXISTS assistant_tools (
  assistant_id TEXT NOT NULL REFERENCES assistants(id) ON DELETE CASCADE,
  tool_key TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  updated_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (assistant_id, tool_key)
);
-- A write the assistant proposed and the customer has to confirm. Statuses are validated in code
-- (no CHECK) because later phases add more of them.
CREATE TABLE IF NOT EXISTS pending_confirmations (
  id TEXT PRIMARY KEY,
  assistant_id TEXT NOT NULL REFERENCES assistants(id) ON DELETE CASCADE,
  conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  tool_key TEXT NOT NULL,
  tool_call_id TEXT NOT NULL,
  input_json TEXT NOT NULL,
  card_json TEXT NOT NULL,
  prepared_json TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  expires_at INTEGER NOT NULL,
  decided_at INTEGER,
  decided_via TEXT,
  result_json TEXT,
  created_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS pending_one_live ON pending_confirmations(conversation_id) WHERE status IN ('pending','committing');
CREATE TABLE IF NOT EXISTS leads (
  id TEXT PRIMARY KEY,
  assistant_id TEXT NOT NULL REFERENCES assistants(id) ON DELETE CASCADE,
  conversation_id TEXT REFERENCES conversations(id) ON DELETE SET NULL,
  name TEXT NOT NULL DEFAULT '',
  phone TEXT,
  email TEXT,
  interest TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL DEFAULT 'lead',
  status TEXT NOT NULL DEFAULT 'new',
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS leads_assistant ON leads(assistant_id, created_at);
-- Append-only audit of every tool call (DPDP). Input and output are encrypted.
CREATE TABLE IF NOT EXISTS tool_calls (
  id TEXT PRIMARY KEY,
  assistant_id TEXT NOT NULL REFERENCES assistants(id) ON DELETE CASCADE,
  conversation_id TEXT REFERENCES conversations(id) ON DELETE SET NULL,
  turn_id TEXT NOT NULL,
  model_call_id TEXT,
  tool_key TEXT NOT NULL,
  provider TEXT NOT NULL,
  kind TEXT NOT NULL,
  phase TEXT NOT NULL,
  status TEXT NOT NULL,
  deny_reason TEXT,
  latency_ms INTEGER,
  actor TEXT NOT NULL DEFAULT 'customer',
  idempotency_key TEXT,
  payload_enc TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS tool_calls_conv ON tool_calls(conversation_id, created_at);
CREATE INDEX IF NOT EXISTS tool_calls_assistant ON tool_calls(assistant_id, created_at);
CREATE TABLE IF NOT EXISTS owner_alerts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  assistant_id TEXT REFERENCES assistants(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  message TEXT NOT NULL,
  dedupe_key TEXT UNIQUE,
  created_at INTEGER NOT NULL,
  resolved_at INTEGER
);
`;

export function db(): Database.Database {
  if (!globalThis.__filewellDb) {
    const file = process.env.DATABASE_PATH || path.join(process.cwd(), "data", "filewell.db");
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const conn = new Database(file);
    conn.pragma("journal_mode = WAL");
    conn.pragma("foreign_keys = ON");
    conn.exec(SCHEMA);
    migrate(conn);
    globalThis.__filewellDb = conn;
  }
  return globalThis.__filewellDb;
}

/** Additive migrations for databases created by earlier versions. */
function migrate(conn: Database.Database) {
  // Users: Razorpay billing (INR) replaced the original Stripe columns.
  const ucols = new Set((conn.prepare("PRAGMA table_info(users)").all() as { name: string }[]).map((c) => c.name));
  const addU = (name: string, ddl: string) => {
    if (!ucols.has(name)) conn.exec(`ALTER TABLE users ADD COLUMN ${name} ${ddl}`);
  };
  addU("billing_cycle", "TEXT");
  addU("subscription_id", "TEXT");
  addU("subscription_status", "TEXT");
  addU("current_period_end", "INTEGER");
  addU("gstin", "TEXT");
  addU("billing_name", "TEXT");
  addU("pending_subscription_id", "TEXT");
  // Client logins: accounts created from an agency's invite link are 'client' accounts.
  addU("account_type", "TEXT NOT NULL DEFAULT 'owner'");
  // Sessions issued before this time are rejected (set when a password is reset).
  addU("password_changed_at", "INTEGER");

  const dcols = new Set((conn.prepare("PRAGMA table_info(documents)").all() as { name: string }[]).map((c) => c.name));
  if (!dcols.has("added_by")) conn.exec("ALTER TABLE documents ADD COLUMN added_by TEXT");
  // Original text (kept so documents can be re-split when the splitter improves) and the splitter version used.
  if (!dcols.has("body")) conn.exec("ALTER TABLE documents ADD COLUMN body TEXT");
  if (!dcols.has("chunker")) conn.exec("ALTER TABLE documents ADD COLUMN chunker INTEGER NOT NULL DEFAULT 1");
  conn.exec("UPDATE users SET plan = 'agency' WHERE plan = 'pro'");

  const cols = new Set((conn.prepare("PRAGMA table_info(assistants)").all() as { name: string }[]).map((c) => c.name));
  const add = (name: string, ddl: string) => {
    if (!cols.has(name)) conn.exec(`ALTER TABLE assistants ADD COLUMN ${name} ${ddl}`);
  };
  add("character_name", "TEXT NOT NULL DEFAULT ''");
  add("character_role", "TEXT NOT NULL DEFAULT 'virtual assistant'");
  add("personality", "TEXT NOT NULL DEFAULT 'friendly'");
  add("avatar_seed", "TEXT NOT NULL DEFAULT ''");
  // Widget language: "auto" (visitor's browser) or a fixed locale; welcome message translations as JSON.
  add("widget_language", "TEXT NOT NULL DEFAULT 'auto'");
  add("welcome_translations", "TEXT NOT NULL DEFAULT '{}'");
  // Guardrails: keep conversations on the business and check replies (on by default).
  add("guardrails", "INTEGER NOT NULL DEFAULT 1");
  // Business details (JSON, see src/lib/business.ts) for the app's About screen and the prompt.
  add("business_profile", "TEXT NOT NULL DEFAULT '{}'");
  // Agentic assistants: 'rag' (answers from the knowledge base) or 'agentic' (can also use tools).
  add("mode", "TEXT NOT NULL DEFAULT 'rag'");
  // Plain-text business rules for the agent (see src/lib/playbook.ts), and the template it started from.
  add("playbook", "TEXT NOT NULL DEFAULT ''");
  add("playbook_template", "TEXT");
  // 'standard' (Sonnet) or 'advanced' (Opus, Agency plan) for agentic turns.
  add("agent_model", "TEXT NOT NULL DEFAULT 'standard'");
  add("timezone", "TEXT NOT NULL DEFAULT 'Asia/Kolkata'");
  // Privacy notice shown before the assistant collects personal details (DPDP).
  add("consent_text", "TEXT NOT NULL DEFAULT ''");

  const mcols = new Set((conn.prepare("PRAGMA table_info(messages)").all() as { name: string }[]).map((c) => c.name));
  // JSON GuardResult when a guardrail blocked the message or replaced the reply.
  if (!mcols.has("guardrail")) conn.exec("ALTER TABLE messages ADD COLUMN guardrail TEXT");
  // Human hand-off: who on the business side wrote an 'agent' message.
  if (!mcols.has("author_id")) conn.exec("ALTER TABLE messages ADD COLUMN author_id TEXT");
  // Agentic turns: compact JSON list of the tools used (full detail is in tool_calls) and model steps.
  if (!mcols.has("tools")) conn.exec("ALTER TABLE messages ADD COLUMN tools TEXT");
  if (!mcols.has("steps")) conn.exec("ALTER TABLE messages ADD COLUMN steps INTEGER NOT NULL DEFAULT 0");

  const ecols = new Set((conn.prepare("PRAGMA table_info(usage_events)").all() as { name: string }[]).map((c) => c.name));
  const addE = (name: string, ddl: string) => {
    if (!ecols.has(name)) conn.exec(`ALTER TABLE usage_events ADD COLUMN ${name} ${ddl}`);
  };
  // One 'model_call' row per model call (RAG answer, agent step, guard), for costs and the fair-use ceiling.
  addE("assistant_id", "TEXT");
  addE("conversation_id", "TEXT");
  addE("model", "TEXT");
  addE("cache_read_tokens", "INTEGER NOT NULL DEFAULT 0");
  addE("cache_write_tokens", "INTEGER NOT NULL DEFAULT 0");
  addE("reasoning_tokens", "INTEGER NOT NULL DEFAULT 0");
  /** Model cost in millionths of a US dollar. */
  addE("cost_micros", "INTEGER NOT NULL DEFAULT 0");

  const ccols = new Set((conn.prepare("PRAGMA table_info(conversations)").all() as { name: string }[]).map((c) => c.name));
  const addC = (name: string, ddl: string) => {
    if (!ccols.has(name)) conn.exec(`ALTER TABLE conversations ADD COLUMN ${name} ${ddl}`);
  };
  // Human hand-off on WhatsApp: 'ai' answers; 'waiting' = customer asked for a person; 'human' = a person took over.
  addC("mode", "TEXT NOT NULL DEFAULT 'ai'");
  addC("handoff_at", "INTEGER");
  addC("handled_by", "TEXT");
  addC("last_customer_at", "INTEGER");
  addC("last_agent_at", "INTEGER");
  // Verified customer identity (WhatsApp: the sender's number) and when they accepted the privacy notice.
  addC("verified_phone", "TEXT");
  addC("verified_via", "TEXT");
  addC("consent_at", "INTEGER");

  // Versioned steps for anything beyond adding a column.
  const version = conn.pragma("user_version", { simple: true }) as number;
  if (version < 1) {
    conn.transaction(() => {
      // A WhatsApp sender's number is verified by Meta.
      conn.exec("UPDATE conversations SET verified_phone = visitor_id, verified_via = 'whatsapp' WHERE source = 'whatsapp' AND visitor_id IS NOT NULL AND verified_phone IS NULL");
      conn.exec("CREATE INDEX IF NOT EXISTS usage_user_month_kind ON usage_events(user_id, month, kind)");
      conn.pragma("user_version = 1");
    })();
  }
  // Backfill characters for assistants created before characters existed.
  const missing = conn.prepare("SELECT id, user_id FROM assistants WHERE character_name = '' OR avatar_seed = ''").all() as { id: string; user_id: string }[];
  if (missing.length) {
    const names = ["Ava", "Milo", "Luna", "Theo", "Iris", "Felix", "Nova", "Oscar", "Hazel", "Leo"];
    const upd = conn.prepare("UPDATE assistants SET character_name = ?, avatar_seed = ? WHERE id = ?");
    missing.forEach((a, i) => upd.run(names[i % names.length] + (i >= names.length ? ` ${Math.floor(i / names.length) + 1}` : ""), Math.random().toString(36).slice(2, 10), a.id));
  }
}

export const now = () => Date.now();
export const currentMonth = () => new Date().toISOString().slice(0, 7);

export type User = {
  id: string;
  email: string;
  name: string;
  password_hash: string;
  role: "user" | "admin";
  /** "owner" for agencies who sign up; "client" for accounts created from an invite link. */
  account_type: "owner" | "client";
  plan: "free" | "growth" | "agency";
  billing_cycle: "monthly" | "yearly" | null;
  subscription_id: string | null;
  /** Razorpay status: created | authenticated | active | pending | halted | cancelled | completed | expired, plus our "cancelling". */
  subscription_status: string | null;
  /** Unix ms when the current paid period ends. */
  current_period_end: number | null;
  gstin: string | null;
  billing_name: string | null;
  /** Subscription created at checkout but not yet confirmed. */
  pending_subscription_id: string | null;
  /** Unix ms of the last password reset; older sessions are signed out. */
  password_changed_at: number | null;
  created_at: number;
};

export type Assistant = {
  id: string;
  user_id: string;
  name: string;
  system_prompt: string;
  welcome_message: string;
  brand_color: string;
  brand_name: string;
  logo_url: string;
  public_key: string;
  widget_enabled: number;
  hide_branding: number;
  character_name: string;
  character_role: string;
  personality: string;
  avatar_seed: string;
  /** "auto" or a locale code from src/lib/i18n/widget.ts. */
  widget_language: string;
  /** JSON object: locale -> translated welcome message. */
  welcome_translations: string;
  /** JSON object of business details; read it with parseBusiness(). */
  business_profile: string;
  /** 1 = keep conversations on the business and check replies; 0 = off. */
  guardrails: number;
  /** "rag" answers from the knowledge base; "agentic" can also use tools (Growth and Agency). */
  mode: "rag" | "agentic";
  /** Plain-text business rules for agentic mode. */
  playbook: string;
  playbook_template: string | null;
  /** "standard" (Sonnet) or "advanced" (Opus, Agency plan) for agentic turns. */
  agent_model: "standard" | "advanced";
  timezone: string;
  /** Privacy notice shown before the assistant collects personal details. */
  consent_text: string;
  created_at: number;
};

export type DocumentRow = {
  id: string;
  assistant_id: string;
  title: string;
  source_type: "file" | "url" | "text";
  source: string;
  status: "processing" | "ready" | "error";
  error: string | null;
  chars: number;
  chunk_count: number;
  embedder: string;
  /** User who added the source (null for sources added before client logins). */
  added_by: string | null;
  /** Original extracted text (null for documents added before it was kept). */
  body: string | null;
  /** Version of src/lib/chunking.ts that split this document. */
  chunker: number;
  created_at: number;
};

export type Conversation = {
  id: string;
  assistant_id: string;
  user_id: string | null;
  source: "app" | "widget" | "whatsapp";
  visitor_id: string | null;
  title: string;
  /** WhatsApp hand-off: "ai" (bot answers), "waiting" (customer asked for a person), "human" (a person took over). */
  mode: "ai" | "waiting" | "human";
  handoff_at: number | null;
  /** User who took over the chat. */
  handled_by: string | null;
  /** Last message from the customer (WhatsApp allows free-form replies for 24 hours after it). */
  last_customer_at: number | null;
  /** Last reply from a person on the business side. */
  last_agent_at: number | null;
  /** Verified customer phone (digits only); WhatsApp conversations use the sender number. */
  verified_phone: string | null;
  verified_via: "whatsapp" | "otp" | "booking_ref" | null;
  /** When the customer accepted the privacy notice. */
  consent_at: number | null;
  created_at: number;
  updated_at: number;
};

export type Message = {
  id: string;
  conversation_id: string;
  /** "agent" = a person on the business side replying during a WhatsApp hand-off. */
  role: "user" | "assistant" | "agent";
  content: string;
  sources: string | null;
  input_tokens: number;
  output_tokens: number;
  /** JSON GuardResult (see src/lib/guardrails.ts) when a guardrail acted on this message. */
  guardrail: string | null;
  /** For "agent" messages: the user who wrote it. */
  author_id: string | null;
  /** Agentic turns: JSON list of tools used (ToolActivity in src/lib/agent/types.ts). */
  tools: string | null;
  steps: number;
  created_at: number;
};

export type Lead = {
  id: string;
  assistant_id: string;
  conversation_id: string | null;
  name: string;
  phone: string | null;
  email: string | null;
  interest: string;
  note: string;
  /** "lead", or "callback" when the customer asked a person to get back to them. */
  kind: "lead" | "callback";
  status: "new" | "contacted" | "closed";
  created_at: number;
};

export type WhatsAppChannel = {
  assistant_id: string;
  hook_id: string;
  phone_number_id: string;
  display_number: string;
  access_token_enc: string;
  app_secret_enc: string;
  verify_token: string;
  enabled: number;
  verified_at: number | null;
  last_inbound_at: number | null;
  last_error: string | null;
  created_at: number;
};

export type SavedPrompt = { id: string; user_id: string; title: string; content: string; created_at: number };
