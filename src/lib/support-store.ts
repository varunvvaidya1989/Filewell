import "server-only";
import { db, now, type User } from "@/lib/db";
import { newId } from "@/lib/ids";
import { HttpError } from "@/lib/api";
import { CATEGORIES, GRIEVANCE_DAYS, GRIEVANCE_OFFICER_EMAIL, grievanceDue, ticketRef, type Category, type NewTicket, type Status, newTicketSchema } from "@/lib/support";

export type Ticket = {
  id: string;
  number: number;
  user_id: string;
  category: Category;
  subject: string;
  status: Status;
  assistant_id: string | null;
  rating: number | null;
  user_seen_at: number;
  staff_seen_at: number | null;
  created_at: number;
  updated_at: number;
  resolved_at: number | null;
};
export type TicketMessage = { id: string; ticket_id: string; author_id: string | null; from_staff: number; body: string; created_at: number; author_name: string | null };
export type TicketListItem = Ticket & { assistant_name: string | null; unread: number; last_body: string | null };

const fmtDay = (ms: number) => new Date(ms).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" });

/** The automatic first reply: a receipt with the reference number, and for grievances the formal timeline. */
function acknowledgement(category: Category, number: number, createdAt: number) {
  const ref = ticketRef(number);
  if (category === "grievance")
    return (
      `Your grievance is registered as ${ref} on ${fmtDay(createdAt)}. This message is our acknowledgement.\n\n` +
      `Our Grievance Officer will look into it and reply here with a resolution by ${fmtDay(grievanceDue(createdAt))} (within ${GRIEVANCE_DAYS} days). ` +
      `You can add more details by replying below. You can also write to the Grievance Officer at ${GRIEVANCE_OFFICER_EMAIL}, quoting ${ref}.`
    );
  if (category === "feedback") return `Thank you! Your feedback is logged as ${ref}. The HelpHai team reads every message, and we'll reply here if we have questions.`;
  return `Thanks, we've received your request ${ref}. We usually reply within one working day (Monday to Saturday, 10 am to 7 pm IST). You'll see our reply here, and a badge on Help & support in the sidebar.`;
}

/** Creates a ticket with the customer's message and the automatic acknowledgement. */
export function createTicket(user: User, input: NewTicket): Ticket {
  const t = newTicketSchema.parse(input);
  const conn = db();
  if (t.assistant_id) {
    const a = conn.prepare("SELECT user_id FROM assistants WHERE id = ?").get(t.assistant_id) as { user_id: string } | undefined;
    if (!a || a.user_id !== user.id) throw new HttpError(400, "Choose one of your own assistants");
  }
  const id = newId("tkt");
  const ts = now();
  conn.transaction(() => {
    const number = (conn.prepare("SELECT COALESCE(MAX(number), 1000) + 1 AS n FROM support_tickets").get() as { n: number }).n;
    conn
      .prepare(
        `INSERT INTO support_tickets (id, number, user_id, category, subject, status, assistant_id, rating, user_seen_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'open', ?, ?, ?, ?, ?)`,
      )
      .run(id, number, user.id, t.category, t.subject, t.assistant_id || null, t.rating, ts, ts, ts);
    const msg = conn.prepare("INSERT INTO support_messages (id, ticket_id, author_id, from_staff, body, created_at) VALUES (?, ?, ?, ?, ?, ?)");
    msg.run(newId("tkm"), id, user.id, 0, t.message, ts);
    msg.run(newId("tkm"), id, null, 1, acknowledgement(t.category, number, ts), ts);
  })();
  return getTicket(id)!;
}

export const getTicket = (id: string) => db().prepare("SELECT * FROM support_tickets WHERE id = ?").get(id) as Ticket | undefined;

/** A ticket the user may see: their own, or any ticket for HelpHai staff (admins). */
export function ticketFor(user: User, id: string): { ticket: Ticket; staff: boolean } {
  const ticket = getTicket(id);
  if (!ticket) throw new HttpError(404, "Request not found");
  if (ticket.user_id === user.id) return { ticket, staff: false };
  if (user.role === "admin") return { ticket, staff: true };
  throw new HttpError(404, "Request not found");
}

export function ticketMessages(ticketId: string): TicketMessage[] {
  return db()
    .prepare(
      `SELECT m.*, COALESCE(NULLIF(u.name, ''), u.email) AS author_name FROM support_messages m LEFT JOIN users u ON u.id = m.author_id
       WHERE m.ticket_id = ? ORDER BY m.created_at, m.rowid`,
    )
    .all(ticketId) as TicketMessage[];
}

/**
 * Adds a reply. A customer's reply puts the ticket back with HelpHai (and reopens a resolved one);
 * a staff reply hands it to the customer unless staff also chose a status.
 */
export function addReply(user: User, ticketId: string, body: string, status?: Status): Ticket {
  const { ticket, staff } = ticketFor(user, ticketId);
  const ts = now();
  const next: Status = status && staff ? status : staff ? "answered" : "open";
  const conn = db();
  conn.transaction(() => {
    conn.prepare("INSERT INTO support_messages (id, ticket_id, author_id, from_staff, body, created_at) VALUES (?, ?, ?, ?, ?, ?)").run(newId("tkm"), ticket.id, user.id, staff ? 1 : 0, body, ts);
    conn
      .prepare(`UPDATE support_tickets SET status = ?, updated_at = ?, resolved_at = ?, ${staff ? "staff_seen_at" : "user_seen_at"} = ? WHERE id = ?`)
      .run(next, ts, next === "resolved" ? ts : null, ts, ticket.id);
  })();
  return getTicket(ticket.id)!;
}

/** Customers can mark their own request resolved; staff can set any status. */
export function setStatus(user: User, ticketId: string, status: Status): Ticket {
  const { ticket, staff } = ticketFor(user, ticketId);
  if (!staff && status !== "resolved") throw new HttpError(403, "Reply to reopen this request.");
  const ts = now();
  db().prepare("UPDATE support_tickets SET status = ?, updated_at = ?, resolved_at = ? WHERE id = ?").run(status, ts, status === "resolved" ? ts : null, ticket.id);
  return getTicket(ticket.id)!;
}

/** Records that the customer (or staff) has read the ticket, which clears its unread badge. */
export function markSeen(ticket: Ticket, staff: boolean) {
  db().prepare(`UPDATE support_tickets SET ${staff ? "staff_seen_at" : "user_seen_at"} = ? WHERE id = ?`).run(now(), ticket.id);
}

const LIST_SQL = `SELECT t.*, a.name AS assistant_name,
    (SELECT COUNT(*) FROM support_messages m WHERE m.ticket_id = t.id AND m.from_staff = 1 AND m.author_id IS NOT NULL AND m.created_at > t.user_seen_at) AS unread,
    (SELECT body FROM support_messages m WHERE m.ticket_id = t.id AND m.author_id IS NOT NULL ORDER BY m.created_at DESC, m.rowid DESC LIMIT 1) AS last_body
  FROM support_tickets t LEFT JOIN assistants a ON a.id = t.assistant_id`;

export const listTickets = (userId: string) => db().prepare(`${LIST_SQL} WHERE t.user_id = ? ORDER BY t.updated_at DESC`).all(userId) as TicketListItem[];

/** Requests with a HelpHai reply the customer hasn't opened yet (the sidebar badge). */
export const unreadTickets = (userId: string) =>
  (
    db()
      .prepare(
        `SELECT COUNT(*) n FROM support_tickets t WHERE t.user_id = ? AND EXISTS
           (SELECT 1 FROM support_messages m WHERE m.ticket_id = t.id AND m.from_staff = 1 AND m.author_id IS NOT NULL AND m.created_at > t.user_seen_at)`,
      )
      .get(userId) as { n: number }
  ).n;

export type StaffListItem = TicketListItem & { owner_name: string; owner_email: string };

/** All requests for HelpHai staff, newest activity first; grievances past their due date come first. */
export function listAllTickets(filter: { status?: Status | "all"; category?: Category | "all" } = {}): StaffListItem[] {
  const where: string[] = [];
  const args: unknown[] = [];
  if (filter.status && filter.status !== "all") (where.push("t.status = ?"), args.push(filter.status));
  if (filter.category && filter.category !== "all") (where.push("t.category = ?"), args.push(filter.category));
  return db()
    .prepare(
      `SELECT t.*, a.name AS assistant_name, COALESCE(NULLIF(u.name, ''), u.email) AS owner_name, u.email AS owner_email, 0 AS unread,
         (SELECT body FROM support_messages m WHERE m.ticket_id = t.id AND m.author_id IS NOT NULL ORDER BY m.created_at DESC, m.rowid DESC LIMIT 1) AS last_body
       FROM support_tickets t JOIN users u ON u.id = t.user_id LEFT JOIN assistants a ON a.id = t.assistant_id
       ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
       ORDER BY (t.category = 'grievance' AND t.status != 'resolved' AND t.created_at < ?) DESC, (t.status = 'open') DESC, t.updated_at DESC LIMIT 300`,
    )
    .all(...args, now() - GRIEVANCE_DAYS * 86_400_000) as StaffListItem[];
}

/** Requests waiting on HelpHai (the Admin badge). */
export const openTicketCount = () => (db().prepare("SELECT COUNT(*) n FROM support_tickets WHERE status = 'open'").get() as { n: number }).n;

export { CATEGORIES };
