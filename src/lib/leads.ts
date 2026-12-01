import "server-only";
import { db, type Lead } from "./db";

export const LEAD_STATUSES = ["new", "contacted", "closed"] as const;

export function listLeads(assistantId: string, limit = 200): Lead[] {
  return db().prepare("SELECT * FROM leads WHERE assistant_id = ? ORDER BY created_at DESC LIMIT ?").all(assistantId, limit) as Lead[];
}

export function newLeadCount(assistantId: string): number {
  return (db().prepare("SELECT COUNT(*) n FROM leads WHERE assistant_id = ? AND status = 'new'").get(assistantId) as { n: number }).n;
}

/** Updates a lead's status; scoped to the assistant so one client can't touch another's leads. */
export function setLeadStatus(assistantId: string, leadId: string, status: Lead["status"]): boolean {
  return db().prepare("UPDATE leads SET status = ? WHERE id = ? AND assistant_id = ?").run(status, leadId, assistantId).changes > 0;
}
