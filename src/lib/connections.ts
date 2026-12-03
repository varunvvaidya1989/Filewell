import "server-only";
import { db, now, type Connection, type ConnectionPurpose, type ConnectionStatus } from "@/lib/db";
import { newId } from "@/lib/ids";
import { decrypt, encrypt, needsReencrypt } from "@/lib/secrets";
import { raiseAlert, resolveAlert } from "@/lib/alerts";
import { GoogleAuthError, refreshAccessToken, revokeToken, type GoogleTokens } from "@/lib/google";

/**
 * Outside accounts an assistant uses (Google: calendar for the scheduler, Sheets for records). Tenant
 * rules (§6.2): every lookup takes the assistant id, connections are never shared between assistants,
 * and tokens never leave this module except as a bearer header (and, for Sheets only, the short-lived
 * drive.file token the owner's browser needs to open the Google Picker).
 */

export type Credentials = { access_token: string; refresh_token: string; expires_at: number };

/** Statuses whose tools are offered to the model. */
export const usable = (s: ConnectionStatus) => s === "connected" || s === "degraded";

/** Failed calls in a row before a connection is marked unreachable and its tools are dropped. */
export const MAX_CONSECUTIVE_FAILURES = 3;

const aad = (c: Pick<Connection, "id" | "assistant_id">) => `connections:${c.id}:${c.assistant_id}`;

export class ConnectionError extends Error {
  constructor(
    public code: "needs_reconnect" | "unavailable",
    message: string,
  ) {
    super(message);
    this.name = "ConnectionError";
  }
}

export function getConnection(assistantId: string, id: string): Connection | null {
  return (db().prepare("SELECT * FROM connections WHERE id = ? AND assistant_id = ?").get(id, assistantId) as Connection | undefined) || null;
}

/** A connection only if it was made for this purpose (a Sheets sign-in can't stand in for a calendar). */
export function getConnectionFor(assistantId: string, id: string, purpose: ConnectionPurpose): Connection | null {
  const c = getConnection(assistantId, id);
  return c && c.purpose === purpose ? c : null;
}

export type PublicConnection = Omit<Connection, "credentials_enc">;

export function listConnections(assistantId: string, purpose?: ConnectionPurpose): PublicConnection[] {
  const rows = db().prepare("SELECT * FROM connections WHERE assistant_id = ? ORDER BY created_at").all(assistantId) as Connection[];
  return rows.filter((r) => !purpose || r.purpose === purpose).map(({ credentials_enc: _, ...rest }) => rest);
}

function writeCredentials(c: Pick<Connection, "id" | "assistant_id">, creds: Credentials) {
  db().prepare("UPDATE connections SET credentials_enc = ?, updated_at = ? WHERE id = ? AND assistant_id = ?").run(encrypt(JSON.stringify(creds), aad(c)), now(), c.id, c.assistant_id);
}

/** API keys for MCP presets (e.g. Razorpay key id and secret), encrypted like Google tokens. */
export function writeSecrets(c: Pick<Connection, "id" | "assistant_id">, secrets: Record<string, string>) {
  db().prepare("UPDATE connections SET credentials_enc = ?, updated_at = ? WHERE id = ? AND assistant_id = ?").run(encrypt(JSON.stringify(secrets), aad(c)), now(), c.id, c.assistant_id);
}

export function readSecrets<T extends Record<string, string>>(c: Connection): T | null {
  if (!c.credentials_enc) return null;
  const plain = decrypt(c.credentials_enc, aad(c));
  try {
    return plain ? (JSON.parse(plain) as T) : null;
  } catch {
    return null;
  }
}

export function readCredentials(c: Connection): Credentials | null {
  if (!c.credentials_enc) return null;
  const plain = decrypt(c.credentials_enc, aad(c));
  if (!plain) return null;
  try {
    const creds = JSON.parse(plain) as Credentials;
    if (needsReencrypt(c.credentials_enc)) writeCredentials(c, creds);
    return creds;
  } catch {
    return null;
  }
}

/**
 * Saves a Google sign-in. Signing in again with the same account for the same purpose updates that
 * connection; the same account used for the calendar and for Sheets is two connections with two grants.
 */
export function saveGoogleConnection(o: { assistantId: string; userId: string | null; tokens: GoogleTokens; email: string | null; purpose?: ConnectionPurpose }): Connection {
  if (!o.tokens.refresh_token) throw new GoogleAuthError("no_refresh_token", "Google didn't return offline access. Please try again.");
  const conn = db();
  const t = now();
  const purpose = o.purpose ?? "calendar";
  const existing = o.email
    ? (conn.prepare("SELECT * FROM connections WHERE assistant_id = ? AND provider = 'google' AND purpose = ? AND account_label = ?").get(o.assistantId, purpose, o.email) as
        | Connection
        | undefined)
    : undefined;
  const id = existing?.id ?? newId("con");
  const name = purpose === "sheets" ? "Google Sheets" : "Google";
  if (!existing)
    conn
      .prepare(
        `INSERT INTO connections (id, assistant_id, provider, purpose, label, account_label, scopes, status, status_changed_at, created_by, created_at, updated_at)
         VALUES (?, ?, 'google', ?, ?, ?, ?, 'connected', ?, ?, ?, ?)`,
      )
      .run(id, o.assistantId, purpose, o.email ? `${name} (${o.email})` : name, o.email, o.tokens.scope || "", t, o.userId, t, t);
  else conn.prepare("UPDATE connections SET scopes = ?, consecutive_failures = 0 WHERE id = ?").run(o.tokens.scope || existing.scopes, id);
  writeCredentials({ id, assistant_id: o.assistantId }, { access_token: o.tokens.access_token, refresh_token: o.tokens.refresh_token, expires_at: t + o.tokens.expires_in * 1000 });
  setStatus(o.assistantId, id, "connected", null);
  return getConnection(o.assistantId, id)!;
}

export function setStatus(assistantId: string, id: string, status: ConnectionStatus, reason: string | null) {
  const c = getConnection(assistantId, id);
  if (!c) return;
  const t = now();
  if (c.status !== status)
    db().prepare("UPDATE connections SET status = ?, status_reason = ?, status_changed_at = ?, updated_at = ? WHERE id = ?").run(status, reason, t, t, id);
  const key = `connection:${id}`;
  const sheets = c.purpose === "sheets";
  if (c.purpose === "mcp") return mcpAlert(assistantId, c, status, key);
  if (status === "connected") resolveAlert(key);
  else if (status === "needs_reconnect")
    raiseAlert({
      assistantId,
      connectionId: id,
      kind: "needs_reconnect",
      dedupeKey: key,
      message: `${c.label} needs to be connected again. Until then the assistant can't ${sheets ? "look up or change your sheet records" : "check or book appointments"}.`,
    });
  else if (status === "unreachable")
    raiseAlert({
      assistantId,
      connectionId: id,
      kind: "connection_down",
      dedupeKey: key,
      message: `${c.label} isn't responding. The assistant offers ${sheets ? "to pass questions to the team" : "a callback instead of booking"} until it's back.`,
    });
}

/** Alerts for MCP connections (Phase 4 presets): no sign-in to redo, but tools can change under us. */
function mcpAlert(assistantId: string, c: Connection, status: ConnectionStatus, key: string) {
  // Turned off by the owner: nothing to warn about.
  if (status === "connected" || status === "disabled") resolveAlert(key);
  else if (status === "needs_review")
    raiseAlert({
      assistantId,
      connectionId: c.id,
      kind: "tools_changed",
      dedupeKey: key,
      message: `${c.label} changed the tools Filewell uses. The assistant won't use it until you check it again in Integrations.`,
    });
  else if (status === "needs_reconnect")
    raiseAlert({ assistantId, connectionId: c.id, kind: "needs_reconnect", dedupeKey: key, message: `${c.label} refused Filewell's key. Connect it again in Integrations with a current API key.` });
  else if (status === "unreachable")
    raiseAlert({ assistantId, connectionId: c.id, kind: "connection_down", dedupeKey: key, message: `${c.label} isn't responding. The assistant offers to pass questions to the team until it's back.` });
}

/** Records the outcome of a call; repeated failures take the connection's tools out of turns. */
export function recordResult(assistantId: string, id: string, ok: boolean, reason?: string) {
  const conn = db();
  const t = now();
  if (ok) {
    conn.prepare("UPDATE connections SET consecutive_failures = 0, last_ok_at = ?, last_check_at = ? WHERE id = ? AND assistant_id = ?").run(t, t, id, assistantId);
    const c = getConnection(assistantId, id);
    if (c && (c.status === "unreachable" || c.status === "degraded")) setStatus(assistantId, id, "connected", null);
    return;
  }
  conn.prepare("UPDATE connections SET consecutive_failures = consecutive_failures + 1, last_check_at = ? WHERE id = ? AND assistant_id = ?").run(t, id, assistantId);
  const c = getConnection(assistantId, id);
  if (!c || c.status === "needs_reconnect" || c.status === "disabled") return;
  if (c.consecutive_failures >= MAX_CONSECUTIVE_FAILURES) setStatus(assistantId, id, "unreachable", reason || "Repeated errors");
  else if (c.status === "connected") setStatus(assistantId, id, "degraded", reason || "Recent errors");
}

// One refresh at a time per connection (a second caller waits for the first). Single machine only: see §5.2.
const refreshing = new Map<string, Promise<string>>();

/** A valid access token, refreshed when it's within 2 minutes of expiring (or when `force` is set after a 401). */
export async function accessToken(assistantId: string, id: string, force = false): Promise<string> {
  const c = getConnection(assistantId, id);
  if (!c) throw new ConnectionError("unavailable", "Connection not found");
  if (c.status === "needs_reconnect" || c.status === "disabled") throw new ConnectionError("needs_reconnect", "The account needs to be connected again");
  const creds = readCredentials(c);
  if (!creds) {
    setStatus(assistantId, id, "needs_reconnect", "Stored sign-in can't be read");
    throw new ConnectionError("needs_reconnect", "The account needs to be connected again");
  }
  if (!force && creds.expires_at - now() > 2 * 60_000) return creds.access_token;

  let p = refreshing.get(id);
  if (!p) {
    p = (async () => {
      try {
        const t = await refreshAccessToken(creds.refresh_token);
        // A rotated refresh token is saved together with the new access token, before either is used.
        writeCredentials(c, { access_token: t.access_token, refresh_token: t.refresh_token || creds.refresh_token, expires_at: now() + t.expires_in * 1000 });
        return t.access_token;
      } catch (e) {
        if (e instanceof GoogleAuthError && (e.code === "invalid_grant" || e.code === "unauthorized_client" || e.code === "invalid_client")) {
          setStatus(assistantId, id, "needs_reconnect", e.code);
          throw new ConnectionError("needs_reconnect", "The account needs to be connected again");
        }
        recordResult(assistantId, id, false, "Token refresh failed");
        throw new ConnectionError("unavailable", "Couldn't refresh the sign-in");
      } finally {
        refreshing.delete(id);
      }
    })();
    refreshing.set(id, p);
  }
  return p;
}

/** Removes a connection (and tells Google to drop the grant). Resources on it lose their calendar. */
export async function disconnect(assistantId: string, id: string): Promise<boolean> {
  const c = getConnection(assistantId, id);
  if (!c) return false;
  const creds = readCredentials(c);
  db().prepare("DELETE FROM connections WHERE id = ? AND assistant_id = ?").run(id, assistantId);
  resolveAlert(`connection:${id}`);
  if (creds?.refresh_token) await revokeToken(creds.refresh_token);
  return true;
}
