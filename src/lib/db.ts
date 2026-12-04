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
-- Phase 2: outside accounts (Google) an assistant uses. Never shared between assistants.
CREATE TABLE IF NOT EXISTS connections (
  id TEXT PRIMARY KEY,
  assistant_id TEXT NOT NULL REFERENCES assistants(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  -- What the connection is for: 'calendar' (scheduler), 'sheets' (records, drive.file only) or 'mcp' (Phase 4 presets).
  purpose TEXT NOT NULL DEFAULT 'calendar',
  -- MCP: the preset ('shopify_storefront') and its settings (JSON, e.g. the shop domain).
  preset TEXT,
  config_json TEXT NOT NULL DEFAULT '{}',
  label TEXT NOT NULL DEFAULT '',
  account_label TEXT,
  scopes TEXT NOT NULL DEFAULT '',
  credentials_enc TEXT,
  status TEXT NOT NULL DEFAULT 'connected',
  status_reason TEXT,
  status_changed_at INTEGER NOT NULL,
  last_check_at INTEGER,
  last_ok_at INTEGER,
  consecutive_failures INTEGER NOT NULL DEFAULT 0,
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS connections_assistant ON connections(assistant_id);
-- OAuth sign-ins in progress (single use, 10 minutes).
-- A company logo for an assistant's widget (header and splash screen). Kept out of the assistants
-- row so the image isn't read on every lookup; served by /api/widget/[key]/logo.
CREATE TABLE IF NOT EXISTS brand_logos (
  assistant_id TEXT PRIMARY KEY REFERENCES assistants(id) ON DELETE CASCADE,
  mime TEXT NOT NULL,
  data BLOB NOT NULL,
  hash TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
-- About the person and business behind an account (src/lib/profile.ts). The legal name and GSTIN
-- stay on users (billing_name, gstin) because billing reads them.
CREATE TABLE IF NOT EXISTS user_profiles (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  phone TEXT NOT NULL DEFAULT '',
  job_title TEXT NOT NULL DEFAULT '',
  whatsapp_updates INTEGER NOT NULL DEFAULT 0,
  business_type TEXT NOT NULL DEFAULT '',
  entity_type TEXT NOT NULL DEFAULT '',
  business_name TEXT NOT NULL DEFAULT '',
  website TEXT NOT NULL DEFAULT '',
  team_size TEXT NOT NULL DEFAULT '',
  client_count TEXT NOT NULL DEFAULT '',
  address_line1 TEXT NOT NULL DEFAULT '',
  address_line2 TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL DEFAULT '',
  state TEXT NOT NULL DEFAULT '',
  postal_code TEXT NOT NULL DEFAULT '',
  country TEXT NOT NULL DEFAULT 'India',
  referral_source TEXT NOT NULL DEFAULT '',
  -- Set when the welcome step is finished or skipped, so it is only shown once.
  onboarded_at INTEGER,
  updated_at INTEGER NOT NULL
);
-- Help & support requests from agency owners to the HelpHai team (src/lib/support-store.ts).
CREATE TABLE IF NOT EXISTS support_tickets (
  id TEXT PRIMARY KEY,
  number INTEGER NOT NULL UNIQUE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category TEXT NOT NULL,
  subject TEXT NOT NULL,
  -- open: waiting on HelpHai · answered: waiting on the customer · resolved
  status TEXT NOT NULL DEFAULT 'open',
  assistant_id TEXT REFERENCES assistants(id) ON DELETE SET NULL,
  rating INTEGER,
  user_seen_at INTEGER NOT NULL,
  staff_seen_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  resolved_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_support_tickets_user ON support_tickets(user_id, updated_at);
CREATE INDEX IF NOT EXISTS idx_support_tickets_status ON support_tickets(status, updated_at);
CREATE TABLE IF NOT EXISTS support_messages (
  id TEXT PRIMARY KEY,
  ticket_id TEXT NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
  -- NULL for automatic messages (the acknowledgement).
  author_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  from_staff INTEGER NOT NULL DEFAULT 0,
  body TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_support_messages_ticket ON support_messages(ticket_id, created_at);
-- An agency sign-in with Google in progress (single use, 10 minutes). Separate from oauth_states,
-- which are for connecting a Google account to one assistant.
CREATE TABLE IF NOT EXISTS login_states (
  id TEXT PRIMARY KEY,
  verifier_enc TEXT NOT NULL,
  nonce TEXT NOT NULL,
  next_path TEXT NOT NULL DEFAULT '/app',
  expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS oauth_states (
  id TEXT PRIMARY KEY,
  assistant_id TEXT NOT NULL REFERENCES assistants(id) ON DELETE CASCADE,
  user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
  connect_link_id TEXT,
  purpose TEXT NOT NULL DEFAULT 'calendar',
  verifier_enc TEXT NOT NULL,
  return_to TEXT NOT NULL DEFAULT '',
  expires_at INTEGER NOT NULL
);
-- A signed, single-use link that lets a client connect their own Google account to one assistant.
CREATE TABLE IF NOT EXISTS connect_links (
  id TEXT PRIMARY KEY,
  assistant_id TEXT NOT NULL REFERENCES assistants(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  provider TEXT NOT NULL DEFAULT 'google',
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  expires_at INTEGER NOT NULL,
  used_at INTEGER,
  created_at INTEGER NOT NULL
);
-- Scheduler (docs/design/agentic-assistant.md §2.2). Times are minutes in the assistant's timezone.
CREATE TABLE IF NOT EXISTS sched_settings (
  assistant_id TEXT PRIMARY KEY REFERENCES assistants(id) ON DELETE CASCADE,
  min_notice_min INTEGER NOT NULL DEFAULT 120,
  booking_window_days INTEGER NOT NULL DEFAULT 30,
  cancel_window_min INTEGER NOT NULL DEFAULT 240,
  slot_step_min INTEGER NOT NULL DEFAULT 15,
  max_active_per_customer INTEGER NOT NULL DEFAULT 2,
  hold_ttl_min INTEGER NOT NULL DEFAULT 10,
  include_customer_name INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'draft',
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sched_resources (
  id TEXT PRIMARY KEY,
  assistant_id TEXT NOT NULL REFERENCES assistants(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'staff',
  calendar_source TEXT NOT NULL DEFAULT 'filewell',
  connection_id TEXT REFERENCES connections(id) ON DELETE SET NULL,
  calendar_id TEXT,
  public_name TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  sort INTEGER NOT NULL DEFAULT 0,
  review_note TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS sched_resources_a ON sched_resources(assistant_id);
CREATE TABLE IF NOT EXISTS sched_services (
  id TEXT PRIMARY KEY,
  assistant_id TEXT NOT NULL REFERENCES assistants(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  aliases TEXT NOT NULL DEFAULT '[]',
  duration_min INTEGER NOT NULL CHECK (duration_min BETWEEN 5 AND 600),
  buffer_before_min INTEGER NOT NULL DEFAULT 0,
  buffer_after_min INTEGER NOT NULL DEFAULT 0,
  price_text TEXT,
  bookable_online INTEGER NOT NULL DEFAULT 1,
  active INTEGER NOT NULL DEFAULT 1,
  sort INTEGER NOT NULL DEFAULT 0,
  review_note TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS sched_services_a ON sched_services(assistant_id);
CREATE TABLE IF NOT EXISTS sched_service_resources (
  service_id TEXT NOT NULL REFERENCES sched_services(id) ON DELETE CASCADE,
  resource_id TEXT NOT NULL REFERENCES sched_resources(id) ON DELETE CASCADE,
  PRIMARY KEY (service_id, resource_id)
);
-- Weekly hours. resource_id NULL = business hours; a resource's own rows narrow them.
CREATE TABLE IF NOT EXISTS sched_hours (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  assistant_id TEXT NOT NULL REFERENCES assistants(id) ON DELETE CASCADE,
  resource_id TEXT REFERENCES sched_resources(id) ON DELETE CASCADE,
  weekday INTEGER NOT NULL CHECK (weekday BETWEEN 0 AND 6),
  open_min INTEGER NOT NULL CHECK (open_min BETWEEN 0 AND 1440),
  close_min INTEGER NOT NULL CHECK (close_min BETWEEN 0 AND 1440),
  review_note TEXT,
  CHECK (close_min > open_min)
);
CREATE INDEX IF NOT EXISTS sched_hours_a ON sched_hours(assistant_id, weekday);
-- Closures and one-off hours (holidays, leave). Local dates.
CREATE TABLE IF NOT EXISTS sched_exceptions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  assistant_id TEXT NOT NULL REFERENCES assistants(id) ON DELETE CASCADE,
  resource_id TEXT REFERENCES sched_resources(id) ON DELETE CASCADE,
  date_from TEXT NOT NULL,
  date_to TEXT NOT NULL,
  open_min INTEGER,
  close_min INTEGER,
  note TEXT
);
CREATE TABLE IF NOT EXISTS sched_drafts (
  id TEXT PRIMARY KEY,
  assistant_id TEXT NOT NULL REFERENCES assistants(id) ON DELETE CASCADE,
  draft_json TEXT NOT NULL DEFAULT '{}',
  evidence_summary TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'running',
  error TEXT,
  created_at INTEGER NOT NULL,
  applied_at INTEGER
);
CREATE INDEX IF NOT EXISTS sched_drafts_a ON sched_drafts(assistant_id, created_at);
-- Source of truth for bookings; Google events are a copy.
CREATE TABLE IF NOT EXISTS bookings (
  id TEXT PRIMARY KEY,
  assistant_id TEXT NOT NULL REFERENCES assistants(id) ON DELETE CASCADE,
  reference TEXT NOT NULL,
  service_id TEXT NOT NULL REFERENCES sched_services(id),
  resource_id TEXT NOT NULL REFERENCES sched_resources(id),
  start_at INTEGER NOT NULL,
  end_at INTEGER NOT NULL,
  block_start INTEGER NOT NULL,
  block_end INTEGER NOT NULL,
  status TEXT NOT NULL,
  customer_phone TEXT NOT NULL,
  customer_name TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT 'assistant',
  conversation_id TEXT REFERENCES conversations(id) ON DELETE SET NULL,
  hold_expires_at INTEGER,
  ext_calendar_id TEXT,
  ext_event_id TEXT,
  sync_status TEXT NOT NULL DEFAULT 'pending',
  sync_error TEXT,
  idempotency_key TEXT,
  rescheduled_from TEXT REFERENCES bookings(id),
  test INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  cancelled_at INTEGER
);
CREATE UNIQUE INDEX IF NOT EXISTS bookings_ref ON bookings(assistant_id, reference);
CREATE UNIQUE INDEX IF NOT EXISTS bookings_idem ON bookings(assistant_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS bookings_resource_time ON bookings(resource_id, block_start) WHERE status IN ('held','confirmed');
CREATE INDEX IF NOT EXISTS bookings_customer ON bookings(assistant_id, customer_phone, start_at);
-- Background jobs (src/lib/jobs). One machine, one writer: the claim UPDATE can't hand a job out twice.
CREATE TABLE IF NOT EXISTS jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,
  dedupe_key TEXT UNIQUE,
  payload TEXT NOT NULL DEFAULT '{}',
  run_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued',
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 5,
  lease_ms INTEGER NOT NULL DEFAULT 60000,
  locked_by TEXT,
  locked_until INTEGER,
  last_error TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS jobs_due ON jobs(status, run_at);
-- Phase 3: a Google Sheets tab the assistant can look up (and, if allowed, add to or update).
-- Column names are the sheet's headings; columns_json says what the assistant may see or change.
CREATE TABLE IF NOT EXISTS sheet_mappings (
  id TEXT PRIMARY KEY,
  assistant_id TEXT NOT NULL REFERENCES assistants(id) ON DELETE CASCADE,
  connection_id TEXT NOT NULL REFERENCES connections(id) ON DELETE CASCADE,
  spreadsheet_id TEXT NOT NULL,
  spreadsheet_title TEXT NOT NULL DEFAULT '',
  sheet_title TEXT NOT NULL,
  header_row INTEGER NOT NULL DEFAULT 1,
  record_noun TEXT NOT NULL DEFAULT 'record',
  key_column TEXT,
  identity_column TEXT,
  ref_column TEXT,
  columns_json TEXT NOT NULL,
  header_fingerprint TEXT NOT NULL,
  allow_add INTEGER NOT NULL DEFAULT 0,
  allow_update INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active',
  status_reason TEXT,
  last_validated_at INTEGER,
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS sheet_mappings_a ON sheet_mappings(assistant_id);
-- Phase 4: the MCP tools a connection was approved with. A tool whose live definition no longer
-- matches its approved fingerprint (or that disappeared) takes the connection to needs_review.
CREATE TABLE IF NOT EXISTS tool_snapshots (
  connection_id TEXT NOT NULL REFERENCES connections(id) ON DELETE CASCADE,
  assistant_id TEXT NOT NULL REFERENCES assistants(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL,
  tool_name TEXT NOT NULL,
  fingerprint TEXT NOT NULL,
  approved_fingerprint TEXT,
  tool_json TEXT NOT NULL,
  seen_at INTEGER NOT NULL,
  approved_at INTEGER,
  PRIMARY KEY (connection_id, endpoint, tool_name)
);
-- Razorpay payment links the assistant made. A customer can only ask about the links of their own
-- conversation; the owner sees them all in Integrations.
CREATE TABLE IF NOT EXISTS payment_links (
  id TEXT PRIMARY KEY,
  assistant_id TEXT NOT NULL REFERENCES assistants(id) ON DELETE CASCADE,
  connection_id TEXT REFERENCES connections(id) ON DELETE SET NULL,
  conversation_id TEXT REFERENCES conversations(id) ON DELETE SET NULL,
  provider_link_id TEXT NOT NULL,
  reference_id TEXT NOT NULL,
  amount INTEGER NOT NULL, -- minor units (paise)
  currency TEXT NOT NULL,
  description TEXT NOT NULL,
  short_url TEXT NOT NULL,
  status TEXT NOT NULL,
  amount_paid INTEGER NOT NULL DEFAULT 0,
  test INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (assistant_id, reference_id)
);
CREATE INDEX IF NOT EXISTS payment_links_conv ON payment_links(conversation_id);
CREATE INDEX IF NOT EXISTS payment_links_a ON payment_links(assistant_id, created_at);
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
  // Sign in with Google: the Google account's stable id ("sub"). Accounts made with Google have no password.
  addU("google_sub", "TEXT");
  conn.exec("CREATE UNIQUE INDEX IF NOT EXISTS users_google_sub ON users(google_sub) WHERE google_sub IS NOT NULL");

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
  // Widget look: header style, accent, font, corners, splash screen (JSON, see src/lib/widget-theme.ts).
  add("widget_theme", "TEXT NOT NULL DEFAULT '{}'");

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

  const acols = new Set((conn.prepare("PRAGMA table_info(owner_alerts)").all() as { name: string }[]).map((c) => c.name));
  // Alerts about a connection (calendar disconnected, sync failed).
  if (!acols.has("connection_id")) conn.exec("ALTER TABLE owner_alerts ADD COLUMN connection_id TEXT");

  // Phase 3: a Google sign-in is for the calendar or for Sheets (separate grants, separate scopes).
  for (const table of ["connections", "oauth_states"]) {
    const c = new Set((conn.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((x) => x.name));
    if (!c.has("purpose")) conn.exec(`ALTER TABLE ${table} ADD COLUMN purpose TEXT NOT NULL DEFAULT 'calendar'`);
  }
  // Phase 4: MCP presets on connections.
  {
    const c = new Set((conn.prepare("PRAGMA table_info(connections)").all() as { name: string }[]).map((x) => x.name));
    if (!c.has("preset")) conn.exec("ALTER TABLE connections ADD COLUMN preset TEXT");
    if (!c.has("config_json")) conn.exec("ALTER TABLE connections ADD COLUMN config_json TEXT NOT NULL DEFAULT '{}'");
  }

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
  /** Empty for accounts made with Google that never set a password. */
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
  /** The linked Google account's id, for Sign in with Google. */
  google_sub: string | null;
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
  /** Widget look (JSON): see src/lib/widget-theme.ts. */
  widget_theme: string;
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
  verified_via: "whatsapp" | "otp" | "booking_ref" | "record_ref" | null;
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

export type ConnectionStatus = "connected" | "needs_review" | "degraded" | "needs_reconnect" | "unreachable" | "disabled";

export type ConnectionPurpose = "calendar" | "sheets" | "mcp";

export type Connection = {
  id: string;
  assistant_id: string;
  provider: "google" | "mcp";
  purpose: ConnectionPurpose;
  /** MCP preset, e.g. 'shopify_storefront'. */
  preset: string | null;
  /** Preset settings (JSON). Never secrets: those go in credentials_enc. */
  config_json: string;
  label: string;
  /** The signed-in account, shown to the owner (e.g. the Google email). */
  account_label: string | null;
  scopes: string;
  /** secrets.encrypt of {access_token, refresh_token, expires_at}, bound to this row. */
  credentials_enc: string | null;
  status: ConnectionStatus;
  status_reason: string | null;
  status_changed_at: number;
  last_check_at: number | null;
  last_ok_at: number | null;
  consecutive_failures: number;
  created_by: string | null;
  created_at: number;
  updated_at: number;
};

export type SchedSettings = {
  assistant_id: string;
  min_notice_min: number;
  booking_window_days: number;
  cancel_window_min: number;
  slot_step_min: number;
  max_active_per_customer: number;
  hold_ttl_min: number;
  /** 1 = put the customer's name on calendar events (off by default: data minimisation). */
  include_customer_name: number;
  /** Only 'active' schedulers offer booking tools. */
  status: "draft" | "active";
  updated_at: number;
};

export type SchedResource = {
  id: string;
  assistant_id: string;
  name: string;
  kind: "staff" | "room" | "equipment";
  calendar_source: "google" | "filewell";
  connection_id: string | null;
  calendar_id: string | null;
  /** What customers see; null = don't name this resource to customers. */
  public_name: string | null;
  active: number;
  sort: number;
  review_note: string | null;
  created_at: number;
};

export type SchedService = {
  id: string;
  assistant_id: string;
  name: string;
  /** JSON array of other names customers use. */
  aliases: string;
  duration_min: number;
  buffer_before_min: number;
  buffer_after_min: number;
  price_text: string | null;
  bookable_online: number;
  active: number;
  sort: number;
  review_note: string | null;
  created_at: number;
};

export type SchedHours = {
  id: number;
  assistant_id: string;
  resource_id: string | null;
  weekday: number;
  open_min: number;
  close_min: number;
  review_note: string | null;
};

export type SchedException = {
  id: number;
  assistant_id: string;
  resource_id: string | null;
  date_from: string;
  date_to: string;
  open_min: number | null;
  close_min: number | null;
  note: string | null;
};

export type BookingStatus = "held" | "confirmed" | "cancelled" | "completed" | "no_show" | "expired";

export type Booking = {
  id: string;
  assistant_id: string;
  reference: string;
  service_id: string;
  resource_id: string;
  /** The appointment itself (UTC ms). */
  start_at: number;
  end_at: number;
  /** The time it blocks, including the service's buffers (used for overlap checks). */
  block_start: number;
  block_end: number;
  status: BookingStatus;
  customer_phone: string;
  customer_name: string;
  note: string;
  source: "assistant" | "owner" | "import";
  conversation_id: string | null;
  hold_expires_at: number | null;
  ext_calendar_id: string | null;
  ext_event_id: string | null;
  sync_status: "pending" | "synced" | "failed" | "not_applicable";
  sync_error: string | null;
  idempotency_key: string | null;
  rescheduled_from: string | null;
  /** 1 = made from the dashboard playground. */
  test: number;
  created_at: number;
  updated_at: number;
  cancelled_at: number | null;
};

export type SheetColumnAccess = "rw" | "ro" | "hidden";
export type SheetColumnType = "text" | "number" | "date" | "phone" | "enum";

export type SheetColumn = {
  /** The heading in the sheet, exactly. */
  header: string;
  /** Model-facing field name, derived from the heading (snake_case, unique in the mapping). */
  field: string;
  /** rw: the assistant may read it and (with add/update on) write it; ro: read only; hidden: never leaves HelpHai. */
  access: SheetColumnAccess;
  type: SheetColumnType;
  enum?: string[];
  description?: string;
  /** Needed when adding a row. */
  required?: boolean;
};

export type SheetMapping = {
  id: string;
  assistant_id: string;
  connection_id: string;
  spreadsheet_id: string;
  spreadsheet_title: string;
  sheet_title: string;
  header_row: number;
  /** What a row is called in tool names and descriptions: 'order', 'student'. */
  record_noun: string;
  /** Heading of the unique id column (e.g. 'Order ID'). */
  key_column: string | null;
  /** Heading of the customer's phone column: every tool is then scoped to the verified phone. */
  identity_column: string | null;
  /** Heading of the column HelpHai writes its confirmation id into (idempotent adds). */
  ref_column: string | null;
  columns_json: string;
  /** sha256 of the heading row when the owner approved the mapping; a change takes the tools offline. */
  header_fingerprint: string;
  allow_add: number;
  allow_update: number;
  status: "active" | "needs_review";
  status_reason: string | null;
  last_validated_at: number | null;
  created_by: string | null;
  created_at: number;
  updated_at: number;
};

export type Job = {
  id: number;
  kind: string;
  dedupe_key: string | null;
  payload: string;
  run_at: number;
  status: "queued" | "running" | "done" | "failed" | "cancelled";
  attempts: number;
  max_attempts: number;
  lease_ms: number;
  locked_by: string | null;
  locked_until: number | null;
  last_error: string | null;
  created_at: number;
  updated_at: number;
};
