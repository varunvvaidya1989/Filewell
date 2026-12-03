import "server-only";
import { db, now } from "@/lib/db";
import { newId } from "@/lib/ids";

/**
 * Owner alerts: things the business must act on (a calendar disconnected, a booking that didn't reach
 * the calendar). One open alert per dedupe key; raising it again while open does nothing, and raising
 * it after it was resolved opens it again.
 */

export type AlertKind = "connection_down" | "needs_reconnect" | "sync_failed" | "cost_ceiling" | "draft_ready" | "sheet_review" | "tools_changed";

export function raiseAlert(o: { assistantId: string; connectionId?: string | null; kind: AlertKind; message: string; dedupeKey: string }) {
  const conn = db();
  const owner = conn.prepare("SELECT user_id FROM assistants WHERE id = ?").get(o.assistantId) as { user_id: string } | undefined;
  if (!owner) return;
  conn
    .prepare(
      `INSERT INTO owner_alerts (id, user_id, assistant_id, connection_id, kind, message, dedupe_key, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(dedupe_key) DO UPDATE SET message = excluded.message, created_at = excluded.created_at, resolved_at = NULL
       WHERE owner_alerts.resolved_at IS NOT NULL`,
    )
    .run(newId("alr"), owner.user_id, o.assistantId, o.connectionId ?? null, o.kind, o.message.slice(0, 500), o.dedupeKey, now());
}

export function resolveAlert(dedupeKey: string) {
  db().prepare("UPDATE owner_alerts SET resolved_at = ? WHERE dedupe_key = ? AND resolved_at IS NULL").run(now(), dedupeKey);
}

export type OwnerAlert = { id: string; assistant_id: string | null; kind: string; message: string; created_at: number };

export function openAlerts(assistantId: string): OwnerAlert[] {
  return db()
    .prepare("SELECT id, assistant_id, kind, message, created_at FROM owner_alerts WHERE assistant_id = ? AND resolved_at IS NULL ORDER BY created_at DESC LIMIT 20")
    .all(assistantId) as OwnerAlert[];
}
