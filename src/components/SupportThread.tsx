import { CalendarClock } from "lucide-react";
import { CATEGORIES, STATUSES, grievanceDue, ticketRef } from "@/lib/support";
import type { Ticket, TicketMessage } from "@/lib/support-store";
import { Badge, Card, cx, fmtDate } from "./ui";

const fmtDay = (ms: number) => new Date(ms).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

export function StatusBadge({ status, staff = false }: { status: Ticket["status"]; staff?: boolean }) {
  const s = STATUSES[status];
  return <Badge tone={s.tone}>{staff ? s.staffLabel : s.label}</Badge>;
}

/** Grievance timeline: when it's due, or how late it is. */
export function GrievanceDue({ ticket }: { ticket: Ticket }) {
  if (ticket.category !== "grievance") return null;
  const due = grievanceDue(ticket.created_at);
  const late = ticket.status !== "resolved" && Date.now() > due;
  return (
    <span className={cx("inline-flex items-center gap-1 text-xs", late ? "text-red-600 font-medium" : "text-slate-500")}>
      <CalendarClock size={13} aria-hidden />
      {ticket.status === "resolved" ? `Resolved ${ticket.resolved_at ? fmtDay(ticket.resolved_at) : ""}` : late ? `Overdue since ${fmtDay(due)}` : `Resolve by ${fmtDay(due)}`}
    </span>
  );
}

/** The request's header and its messages. `viewer` decides whose messages sit on the right. */
export function SupportThread(props: { ticket: Ticket; messages: TicketMessage[]; viewer: "customer" | "staff"; assistantName?: string | null; customerName?: string }) {
  const { ticket: t } = props;
  return (
    <div className="space-y-4">
      <Card className="p-5">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div className="min-w-0">
            <p className="text-xs font-medium text-slate-500">
              {ticketRef(t.number)} · {CATEGORIES[t.category].label}
              {props.assistantName ? ` · ${props.assistantName}` : ""}
            </p>
            <h1 className="text-lg font-semibold mt-0.5 break-words">{t.subject}</h1>
            <p className="text-xs text-slate-500 mt-1">
              Opened {fmtDate(t.created_at)}
              {props.customerName ? ` by ${props.customerName}` : ""}
              {t.rating ? ` · Rated ${t.rating}/5` : ""}
            </p>
          </div>
          <div className="flex flex-col items-end gap-1.5">
            <StatusBadge status={t.status} staff={props.viewer === "staff"} />
            <GrievanceDue ticket={t} />
          </div>
        </div>
      </Card>

      <ol className="space-y-3" aria-label="Messages">
        {props.messages.map((m) => {
          const mine = props.viewer === "staff" ? !!m.from_staff : !m.from_staff;
          const auto = !!m.from_staff && !m.author_id;
          return (
            <li key={m.id} className={cx("flex", mine ? "justify-end" : "justify-start")}>
              <div className={cx("max-w-[85%] sm:max-w-[75%] rounded-2xl px-4 py-3", auto ? "bg-slate-50 border border-dashed border-slate-300" : mine ? "bg-brand-50 border border-brand-100" : "bg-white border border-slate-200")}>
                <div className="flex items-center gap-2 text-xs text-slate-500 mb-1">
                  {m.from_staff ? (
                    <span className="inline-flex items-center gap-1.5 font-medium text-slate-700">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src="/icon.svg" width={16} height={16} alt="" aria-hidden className="rounded" /> {auto ? "Automatic reply" : props.viewer === "staff" ? m.author_name || "HelpHai team" : "HelpHai team"}
                    </span>
                  ) : (
                    <span className="font-medium text-slate-700">{props.viewer === "customer" ? "You" : m.author_name || props.customerName}</span>
                  )}
                  <span>· {fmtDate(m.created_at)}</span>
                </div>
                <p className="text-sm whitespace-pre-wrap break-words">{m.body}</p>
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
