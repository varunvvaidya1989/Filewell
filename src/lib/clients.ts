import "server-only";
import crypto from "node:crypto";
import { db, now, type Assistant, type User } from "./db";
import { newId } from "./ids";
import { hashPassword } from "./auth";
import { parsePermissions, type Permission } from "./access";
import { planFor } from "./plans";
import { HttpError } from "./api";

/**
 * Client logins: an agency (owner account) invites a client by email to one or more of its
 * assistants. The invite is a single-use link the agency copies and sends; only a hash of the
 * token is stored. Accepting it grants rows in `assistant_access`.
 */

export const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
/** Permissions an agency can give clients today. `reply` arrives with WhatsApp hand-off. */
export const CLIENT_PERMISSIONS = ["knowledge", "inbox"] as const satisfies readonly Permission[];
export type ClientPermission = (typeof CLIENT_PERMISSIONS)[number];

/** Errors from this module carry an HTTP status; API routes return them as-is. */
export class ClientError extends HttpError {}

type InviteRow = {
  id: string;
  owner_id: string;
  email: string;
  token_hash: string;
  assistant_ids: string;
  permissions: string;
  created_at: number;
  expires_at: number;
  accepted_at: number | null;
  accepted_by: string | null;
  revoked_at: number | null;
};

export type InviteStatus = "valid" | "expired" | "used" | "revoked";

const hashToken = (token: string) => crypto.createHash("sha256").update(token).digest("hex");
const normEmail = (e: string) => e.trim().toLowerCase();

export function isOwnerAccount(user: Pick<User, "account_type">) {
  return user.account_type !== "client";
}

function ownedAssistants(ownerId: string, ids: string[]): Assistant[] {
  if (!ids.length) return [];
  const rows = db()
    .prepare(`SELECT * FROM assistants WHERE user_id = ? AND id IN (${ids.map(() => "?").join(",")})`)
    .all(ownerId, ...ids) as Assistant[];
  return rows;
}

/** Distinct people (other than the owner) holding access to any of the owner's assistants. */
function clientIds(ownerId: string): Set<string> {
  const rows = db()
    .prepare(
      `SELECT DISTINCT x.user_id FROM assistant_access x JOIN assistants a ON a.id = x.assistant_id
       WHERE a.user_id = ? AND x.user_id != ? AND x.permissions != ''`,
    )
    .all(ownerId, ownerId) as { user_id: string }[];
  return new Set(rows.map((r) => r.user_id));
}

function pendingRows(ownerId: string): InviteRow[] {
  return db()
    .prepare("SELECT * FROM invites WHERE owner_id = ? AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > ? ORDER BY created_at DESC")
    .all(ownerId, now()) as InviteRow[];
}

/** Client logins in use: existing clients plus pending invites to people who aren't clients yet. */
export function clientSeatsUsed(ownerId: string): number {
  const ids = clientIds(ownerId);
  const emails = new Set<string>();
  if (ids.size) {
    const rows = db()
      .prepare(`SELECT email FROM users WHERE id IN (${[...ids].map(() => "?").join(",")})`)
      .all(...ids) as { email: string }[];
    rows.forEach((r) => emails.add(r.email));
  }
  const pendingNew = new Set(pendingRows(ownerId).map((r) => r.email).filter((e) => !emails.has(e)));
  return ids.size + pendingNew.size;
}

export function createInvite(
  owner: User,
  input: { email: string; assistantIds: string[]; permissions: string[] },
  appUrl: string,
): { id: string; url: string; expiresAt: number } {
  if (!isOwnerAccount(owner)) throw new ClientError(403, "Only the account owner can invite clients.");
  const limit = planFor(owner.plan).clientLogins;
  if (limit <= 0) throw new ClientError(402, "Client logins are available on the Growth and Agency plans.");

  const email = normEmail(input.email);
  if (email === normEmail(owner.email)) throw new ClientError(400, "You can't invite yourself.");

  const perms = [...new Set(input.permissions)].filter((p): p is ClientPermission => (CLIENT_PERMISSIONS as readonly string[]).includes(p));
  if (!perms.length) throw new ClientError(400, "Choose at least one permission.");

  const ids = [...new Set(input.assistantIds)];
  if (!ids.length) throw new ClientError(400, "Choose at least one assistant.");
  if (ownedAssistants(owner.id, ids).length !== ids.length) throw new ClientError(404, "Assistant not found.");

  const existing = db().prepare("SELECT id FROM users WHERE email = ?").get(email) as { id: string } | undefined;
  const alreadyClient = existing ? clientIds(owner.id).has(existing.id) : false;
  const alreadyPending = pendingRows(owner.id).some((r) => r.email === email);
  if (!alreadyClient && !alreadyPending && clientSeatsUsed(owner.id) >= limit)
    throw new ClientError(402, `Your plan includes ${limit} client login${limit === 1 ? "" : "s"}. Remove a client or upgrade to invite more.`);

  const token = crypto.randomBytes(32).toString("base64url");
  const id = newId("inv");
  const t = now();
  const expiresAt = t + INVITE_TTL_MS;
  db()
    .prepare(
      "INSERT INTO invites (id, owner_id, email, token_hash, assistant_ids, permissions, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .run(id, owner.id, email, hashToken(token), JSON.stringify(ids), perms.join(","), t, expiresAt);
  return { id, url: `${appUrl}/invite/${token}`, expiresAt };
}

export type InviteView = {
  id: string;
  status: InviteStatus;
  email: string;
  ownerName: string;
  assistants: { id: string; name: string }[];
  permissions: ClientPermission[];
  expiresAt: number;
  accountExists: boolean;
};

function statusOf(r: InviteRow): InviteStatus {
  if (r.revoked_at) return "revoked";
  if (r.accepted_at) return "used";
  if (r.expires_at <= now()) return "expired";
  return "valid";
}

function rowByToken(token: string): InviteRow | undefined {
  if (!token || token.length > 200) return undefined;
  return db().prepare("SELECT * FROM invites WHERE token_hash = ?").get(hashToken(token)) as InviteRow | undefined;
}

/** What the invite page shows. Returns null for unknown tokens. */
export function viewInvite(token: string): InviteView | null {
  const r = rowByToken(token);
  if (!r) return null;
  const owner = db().prepare("SELECT name, email FROM users WHERE id = ?").get(r.owner_id) as { name: string; email: string } | undefined;
  const assistants = ownedAssistants(r.owner_id, JSON.parse(r.assistant_ids) as string[]).map((a) => ({ id: a.id, name: a.name }));
  return {
    id: r.id,
    status: statusOf(r),
    email: r.email,
    ownerName: owner?.name || owner?.email || "Your agency",
    assistants,
    permissions: [...parsePermissions(r.permissions)].filter((p): p is ClientPermission => (CLIENT_PERMISSIONS as readonly string[]).includes(p)),
    expiresAt: r.expires_at,
    accountExists: !!db().prepare("SELECT 1 FROM users WHERE email = ?").get(r.email),
  };
}

function usableInvite(token: string): InviteRow {
  const r = rowByToken(token);
  if (!r) throw new ClientError(404, "This invite link isn't valid.");
  const status = statusOf(r);
  if (status === "expired") throw new ClientError(410, "This invite link has expired. Ask for a new one.");
  if (status === "used") throw new ClientError(410, "This invite link has already been used.");
  if (status === "revoked") throw new ClientError(410, "This invite was cancelled.");
  return r;
}

/** Adds the invite's permissions to the user's existing access, assistant by assistant. */
function applyInvite(r: InviteRow, userId: string) {
  const conn = db();
  const assistants = ownedAssistants(r.owner_id, JSON.parse(r.assistant_ids) as string[]);
  const get = conn.prepare("SELECT permissions FROM assistant_access WHERE assistant_id = ? AND user_id = ?");
  const upsert = conn.prepare(
    `INSERT INTO assistant_access (assistant_id, user_id, permissions, invited_by, created_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(assistant_id, user_id) DO UPDATE SET permissions = excluded.permissions`,
  );
  conn.transaction(() => {
    // Mark used first; the WHERE clause makes a second, concurrent accept a no-op.
    const marked = conn
      .prepare("UPDATE invites SET accepted_at = ?, accepted_by = ? WHERE id = ? AND accepted_at IS NULL AND revoked_at IS NULL")
      .run(now(), userId, r.id);
    if (!marked.changes) throw new ClientError(410, "This invite link has already been used.");
    for (const a of assistants) {
      const current = parsePermissions((get.get(a.id, userId) as { permissions: string } | undefined)?.permissions);
      for (const p of parsePermissions(r.permissions)) current.add(p);
      upsert.run(a.id, userId, [...current].join(","), r.owner_id, now());
    }
  })();
}

/** A signed-in user accepts an invite addressed to their email. */
export function acceptInvite(token: string, user: User) {
  const r = usableInvite(token);
  if (normEmail(user.email) !== r.email)
    throw new ClientError(403, `This invite is for ${r.email}. Log out and open the link again to accept it with that email.`);
  if (user.id === r.owner_id) throw new ClientError(400, "You can't accept your own invite.");
  applyInvite(r, user.id);
}

/** Someone without an account sets a name and password from the invite link. */
export async function createClientFromInvite(token: string, input: { name: string; password: string }): Promise<string> {
  const r = usableInvite(token);
  if (db().prepare("SELECT 1 FROM users WHERE email = ?").get(r.email))
    throw new ClientError(409, "An account with this email already exists. Log in to accept the invite.");
  const id = newId("usr");
  const passwordHash = await hashPassword(input.password);
  // Password hashing yields, so two signups with the same link can both get here. The unique email
  // (and applyInvite's guarded UPDATE) make sure only one wins; the other gets a clear message.
  try {
    db()
      .prepare("INSERT INTO users (id, email, name, password_hash, role, account_type, created_at) VALUES (?, ?, ?, ?, 'user', 'client', ?)")
      .run(id, r.email, input.name.trim(), passwordHash, now());
  } catch (e) {
    if ((e as { code?: string }).code === "SQLITE_CONSTRAINT_UNIQUE") throw new ClientError(410, "This invite link has already been used.");
    throw e;
  }
  try {
    applyInvite(r, id);
  } catch (e) {
    db().prepare("DELETE FROM users WHERE id = ?").run(id);
    throw e;
  }
  return id;
}

export type ClientSummary = {
  id: string;
  name: string;
  email: string;
  /** False for agencies you shared with: only client accounts can have their password reset by you. */
  isClientAccount: boolean;
  access: { assistantId: string; assistantName: string; permissions: ClientPermission[] }[];
};

export function listClients(ownerId: string): ClientSummary[] {
  const rows = db()
    .prepare(
      `SELECT u.id, u.name, u.email, u.account_type, a.id AS assistant_id, a.name AS assistant_name, x.permissions
       FROM assistant_access x JOIN assistants a ON a.id = x.assistant_id JOIN users u ON u.id = x.user_id
       WHERE a.user_id = ? AND x.user_id != ? AND x.permissions != ''
       ORDER BY u.email, a.name`,
    )
    .all(ownerId, ownerId) as { id: string; name: string; email: string; account_type: string; assistant_id: string; assistant_name: string; permissions: string }[];
  const byId = new Map<string, ClientSummary>();
  for (const r of rows) {
    const c = byId.get(r.id) || { id: r.id, name: r.name, email: r.email, isClientAccount: r.account_type === "client", access: [] };
    c.access.push({
      assistantId: r.assistant_id,
      assistantName: r.assistant_name,
      permissions: [...parsePermissions(r.permissions)].filter((p): p is ClientPermission => (CLIENT_PERMISSIONS as readonly string[]).includes(p)),
    });
    byId.set(r.id, c);
  }
  return [...byId.values()];
}

export type PendingInvite = { id: string; email: string; assistants: string[]; permissions: string[]; createdAt: number; expiresAt: number };

export function listPendingInvites(ownerId: string): PendingInvite[] {
  return pendingRows(ownerId).map((r) => ({
    id: r.id,
    email: r.email,
    assistants: ownedAssistants(ownerId, JSON.parse(r.assistant_ids) as string[]).map((a) => a.name),
    permissions: r.permissions.split(",").filter(Boolean),
    createdAt: r.created_at,
    expiresAt: r.expires_at,
  }));
}

export function revokeInvite(owner: User, inviteId: string) {
  const r = db()
    .prepare("UPDATE invites SET revoked_at = ? WHERE id = ? AND owner_id = ? AND accepted_at IS NULL AND revoked_at IS NULL")
    .run(now(), inviteId, owner.id);
  if (!r.changes) throw new ClientError(404, "Invite not found.");
}

/** Sets one client's permissions on one of the owner's assistants. Empty removes access to it. */
export function setClientAccess(owner: User, clientId: string, assistantId: string, permissions: string[]) {
  if (!isOwnerAccount(owner)) throw new ClientError(403, "Only the account owner can change client access.");
  if (clientId === owner.id) throw new ClientError(400, "You always have full access to your own assistants.");
  if (!ownedAssistants(owner.id, [assistantId]).length) throw new ClientError(404, "Assistant not found.");
  const perms = [...new Set(permissions)].filter((p) => (CLIENT_PERMISSIONS as readonly string[]).includes(p));
  const existing = db().prepare("SELECT permissions FROM assistant_access WHERE assistant_id = ? AND user_id = ?").get(assistantId, clientId);
  if (!perms.length) {
    db().prepare("DELETE FROM assistant_access WHERE assistant_id = ? AND user_id = ?").run(assistantId, clientId);
    return;
  }
  // Adding a new assistant for someone is only allowed if they're already one of this owner's clients.
  if (!existing && !clientIds(owner.id).has(clientId)) throw new ClientError(404, "Client not found.");
  db()
    .prepare(
      `INSERT INTO assistant_access (assistant_id, user_id, permissions, invited_by, created_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(assistant_id, user_id) DO UPDATE SET permissions = excluded.permissions`,
    )
    .run(assistantId, clientId, perms.join(","), owner.id, now());
}

/** Removes a client's access to all of the owner's assistants. Their login keeps working elsewhere. */
export function removeClient(owner: User, clientId: string) {
  const r = db()
    .prepare("DELETE FROM assistant_access WHERE user_id = ? AND assistant_id IN (SELECT id FROM assistants WHERE user_id = ?)")
    .run(clientId, owner.id);
  if (!r.changes) throw new ClientError(404, "Client not found.");
}

export type AssistantListItem = Assistant & {
  doc_count: number;
  conv_count: number;
  shared: boolean;
  owner_name: string | null;
  permissions: Permission[];
};

/** Assistants the user owns plus those shared with them. */
export function listAssistantsFor(user: User): AssistantListItem[] {
  return (
    db()
      .prepare(
        `SELECT a.*, (SELECT COUNT(*) FROM documents d WHERE d.assistant_id = a.id) AS doc_count,
                (SELECT COUNT(*) FROM conversations c WHERE c.assistant_id = a.id) AS conv_count,
                CASE WHEN a.user_id = @uid THEN 0 ELSE 1 END AS shared,
                CASE WHEN a.user_id = @uid THEN NULL ELSE COALESCE(NULLIF(o.name, ''), o.email) END AS owner_name,
                COALESCE(x.permissions, '') AS perm_list
         FROM assistants a
         JOIN users o ON o.id = a.user_id
         LEFT JOIN assistant_access x ON x.assistant_id = a.id AND x.user_id = @uid
         WHERE a.user_id = @uid OR (x.user_id IS NOT NULL AND x.permissions != '')
         ORDER BY shared, a.created_at DESC`,
      )
      .all({ uid: user.id }) as (Assistant & { doc_count: number; conv_count: number; shared: number; owner_name: string | null; perm_list: string })[]
  ).map(({ perm_list, shared, ...a }) => ({ ...a, shared: !!shared, permissions: [...parsePermissions(perm_list)] }));
}
