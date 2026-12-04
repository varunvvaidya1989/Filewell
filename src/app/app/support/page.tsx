import Link from "next/link";
import { Clock, LifeBuoy, Mail, Plus, ShieldAlert } from "lucide-react";
import { requireOwner } from "@/lib/auth";
import { listTickets } from "@/lib/support-store";
import { CATEGORIES, GRIEVANCE_DAYS, GRIEVANCE_OFFICER_EMAIL, SUPPORT_EMAIL, ticketRef } from "@/lib/support";
import { ButtonLink, Card, EmptyState, PageHeader, cx, fmtDate } from "@/components/ui";
import { GrievanceDue, StatusBadge } from "@/components/SupportThread";

export const metadata = { title: "Help & support" };
export const dynamic = "force-dynamic";

export default async function SupportPage() {
  const user = await requireOwner();
  const tickets = listTickets(user.id);
  return (
    <div className="p-4 sm:p-8 max-w-6xl mx-auto">
      <PageHeader
        title="Help & support"
        description="Ask a question, report a problem, share feedback or raise a complaint. Replies from the HelpHai team appear here."
        actions={
          <ButtonLink href="/app/support/new">
            <Plus size={16} aria-hidden /> New request
          </ButtonLink>
        }
      />
      <div className="grid lg:grid-cols-[1fr_300px] gap-6 items-start">
        <section aria-labelledby="your-requests">
          <h2 id="your-requests" className="sr-only">Your requests</h2>
          {tickets.length === 0 ? (
            <EmptyState icon={<LifeBuoy size={32} />} title="No requests yet">
              <p>Stuck on something, or have an idea? Send us a request and we&rsquo;ll reply here.</p>
              <div className="mt-4">
                <ButtonLink href="/app/support/new">New request</ButtonLink>
              </div>
            </EmptyState>
          ) : (
            <Card className="divide-y divide-slate-100 overflow-hidden">
              {tickets.map((t) => (
                <Link key={t.id} href={`/app/support/${t.id}`} className="flex items-start gap-3 px-4 py-3.5 hover:bg-slate-50 transition-colors duration-200">
                  <span className={cx("mt-2 h-2 w-2 shrink-0 rounded-full", t.unread ? "bg-brand-600" : "bg-transparent")} aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2 flex-wrap">
                      <span className={cx("truncate", t.unread ? "font-semibold" : "font-medium")}>{t.subject}</span>
                      {t.unread > 0 && <span className="sr-only">New reply</span>}
                    </span>
                    <span className="block text-xs text-slate-500 mt-0.5">
                      {ticketRef(t.number)} · {CATEGORIES[t.category].label}
                      {t.assistant_name ? ` · ${t.assistant_name}` : ""} · updated {fmtDate(t.updated_at)}
                    </span>
                    {t.last_body && <span className="text-sm text-slate-600 mt-1 line-clamp-1 break-all sm:break-normal">{t.last_body}</span>}
                  </span>
                  <span className="flex flex-col items-end gap-1 shrink-0">
                    <StatusBadge status={t.status} />
                    <GrievanceDue ticket={t} />
                  </span>
                </Link>
              ))}
            </Card>
          )}
        </section>

        <aside className="space-y-4">
          <Card className="p-5 space-y-3 text-sm">
            <h2 className="font-semibold">When we reply</h2>
            <p className="flex gap-2 text-slate-600">
              <Clock size={16} className="shrink-0 mt-0.5 text-slate-400" aria-hidden />
              Usually within one working day. Monday to Saturday, 10 am to 7 pm IST.
            </p>
            <p className="flex gap-2 text-slate-600">
              <Mail size={16} className="shrink-0 mt-0.5 text-slate-400" aria-hidden />
              Can&rsquo;t reach your account? Email {SUPPORT_EMAIL} from your account&rsquo;s email address.
            </p>
          </Card>
          <Card className="p-5 space-y-2 text-sm">
            <h2 className="font-semibold flex items-center gap-2">
              <ShieldAlert size={16} className="text-slate-400" aria-hidden /> Grievances
            </h2>
            <p className="text-slate-600">
              Complaints, including about personal data, are acknowledged at once and resolved within {GRIEVANCE_DAYS} days by our Grievance
              Officer ({GRIEVANCE_OFFICER_EMAIL}).
            </p>
            <Link href="/app/support/new?type=grievance" className="inline-flex min-h-11 sm:min-h-0 items-center font-medium text-brand-700 hover:underline">
              Raise a grievance →
            </Link>
          </Card>
        </aside>
      </div>
    </div>
  );
}
