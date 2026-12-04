import Link from "next/link";
import { listAllTickets } from "@/lib/support-store";
import { CATEGORIES, STATUSES, ticketRef, type Category, type Status } from "@/lib/support";
import { Card, EmptyState, PageHeader, cx, fmtDate } from "@/components/ui";
import { GrievanceDue, StatusBadge } from "@/components/SupportThread";

export const metadata = { title: "Support · Admin" };
export const dynamic = "force-dynamic";

const pill = (active: boolean) =>
  cx("rounded-md px-2.5 min-h-11 sm:min-h-8 inline-flex items-center text-xs font-medium", active ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100");

export default async function AdminSupport({ searchParams }: { searchParams: Promise<{ status?: string; category?: string }> }) {
  const sp = await searchParams;
  const status = (sp.status && (sp.status === "all" || sp.status in STATUSES) ? sp.status : "open") as Status | "all";
  const category = (sp.category && sp.category in CATEGORIES ? sp.category : "all") as Category | "all";
  const tickets = listAllTickets({ status, category });
  const href = (s: string, c: string) => `/admin/support?status=${s}${c !== "all" ? `&category=${c}` : ""}`;
  return (
    <div>
      <PageHeader title="Support requests" description="Questions, billing, feedback and grievances from agencies. Overdue grievances are listed first." />
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 mb-4">
        <nav className="flex gap-1 flex-wrap" aria-label="Status">
          {(["open", "answered", "resolved", "all"] as const).map((s) => (
            <Link key={s} href={href(s, category)} className={pill(status === s)} aria-current={status === s ? "page" : undefined}>
              {s === "all" ? "All" : STATUSES[s].staffLabel}
            </Link>
          ))}
        </nav>
        <nav className="flex gap-1 flex-wrap" aria-label="Type">
          {(["all", ...Object.keys(CATEGORIES)] as (Category | "all")[]).map((c) => (
            <Link key={c} href={href(status, c)} className={pill(category === c)} aria-current={category === c ? "page" : undefined}>
              {c === "all" ? "Every type" : CATEGORIES[c].label}
            </Link>
          ))}
        </nav>
      </div>
      {tickets.length === 0 ? (
        <EmptyState title="Nothing here">No requests match these filters.</EmptyState>
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs text-slate-500 uppercase tracking-wide">
              <tr>
                <th className="px-4 py-2.5">Request</th>
                <th className="px-4">From</th>
                <th className="px-4">Type</th>
                <th className="px-4">Status</th>
                <th className="px-4 whitespace-nowrap">Updated</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {tickets.map((t) => (
                <tr key={t.id} className="align-top">
                  <td className="px-4 py-3 max-w-md">
                    <Link href={`/admin/support/${t.id}`} className="font-medium hover:text-brand-700">
                      {t.subject}
                    </Link>
                    <div className="text-xs text-slate-500">
                      {ticketRef(t.number)}
                      {t.assistant_name ? ` · ${t.assistant_name}` : ""}
                      {t.rating ? ` · ${t.rating}/5` : ""}
                    </div>
                    {t.last_body && <div className="text-xs text-slate-600 mt-1 line-clamp-1">{t.last_body}</div>}
                  </td>
                  <td className="px-4 py-3">
                    <div>{t.owner_name}</div>
                    <div className="text-xs text-slate-500">{t.owner_email}</div>
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    {CATEGORIES[t.category].label}
                    <div>
                      <GrievanceDue ticket={t} />
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <StatusBadge status={t.status} staff />
                  </td>
                  <td className="px-4 py-3 text-slate-500 whitespace-nowrap">{fmtDate(t.updated_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}
