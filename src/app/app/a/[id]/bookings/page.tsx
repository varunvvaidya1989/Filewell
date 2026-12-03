import Link from "next/link";
import { CalendarDays } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { can, requireAssistantPage } from "@/lib/access";
import { listBookings } from "@/lib/agent/providers/scheduler/bookings";
import { formatLocal } from "@/lib/agent/providers/scheduler/time";
import { Badge, Card, EmptyState } from "@/components/ui";
import { BookingActions } from "@/components/BookingActions";

export const dynamic = "force-dynamic";

const SYNC: Record<string, { label: string; tone: "green" | "amber" | "red" | "slate" } | undefined> = {
  synced: { label: "In calendar", tone: "green" },
  pending: { label: "Adding to calendar", tone: "amber" },
  failed: { label: "Not in calendar", tone: "red" },
};

export default async function BookingsPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ all?: string }> }) {
  const { id } = await params;
  const { all } = await searchParams;
  const user = await requireUser();
  const { assistant: a, ctx } = requireAssistantPage(user, id, "inbox");
  const tz = a.timezone || "Asia/Kolkata";
  const rows = listBookings(id, { includeCancelled: all === "1" });
  const canEdit = can(ctx, "reply");

  return (
    <div className="p-4 sm:p-8 max-w-6xl w-full mx-auto">
      <div className="mb-4 flex items-end justify-between gap-3 flex-wrap">
        <div>
          <h2 className="text-lg font-semibold">Bookings</h2>
          <p className="text-sm text-slate-500">Appointments customers booked with {a.character_name}, from yesterday on. Times are in {tz}.</p>
        </div>
        <Link href={all === "1" ? `/app/a/${id}/bookings` : `/app/a/${id}/bookings?all=1`} className="text-sm text-brand-700 underline underline-offset-2 min-h-11 sm:min-h-0 inline-flex items-center">
          {all === "1" ? "Hide cancelled" : "Show cancelled and past"}
        </Link>
      </div>
      {!rows.length ? (
        <EmptyState icon={<CalendarDays size={22} />} title="No bookings yet">
          When customers book through the assistant, their appointments appear here.
        </EmptyState>
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-slate-500 border-b border-slate-200">
              <tr>
                <th className="px-4 py-2.5 font-medium whitespace-nowrap">When</th>
                <th className="px-4 py-2.5 font-medium">Service</th>
                <th className="px-4 py-2.5 font-medium">Customer</th>
                <th className="px-4 py-2.5 font-medium">Reference</th>
                <th className="px-4 py-2.5 font-medium">Status</th>
                <th className="px-4 py-2.5 font-medium"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((b) => (
                <tr key={b.id} className="border-b border-slate-100 last:border-0 align-top">
                  <td className="px-4 py-3 whitespace-nowrap">{formatLocal(b.start_at, tz)}</td>
                  <td className="px-4 py-3">
                    <div>{b.service_name}</div>
                    <div className="text-slate-500">{b.resource_name}</div>
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    <div>{b.customer_name || "—"}</div>
                    <div className="text-slate-500">+{b.customer_phone}</div>
                    {b.conversation_id && (
                      <Link href={`/app/a/${id}/conversations?c=${b.conversation_id}`} className="text-xs text-brand-700 hover:underline">
                        Open conversation
                      </Link>
                    )}
                  </td>
                  <td className="px-4 py-3 font-mono">{b.reference.split("~")[0]}</td>
                  <td className="px-4 py-3 space-x-1 whitespace-nowrap">
                    <Badge tone={b.status === "confirmed" ? "green" : b.status === "cancelled" ? "slate" : "amber"}>{b.status.replace("_", "-")}</Badge>
                    {b.test ? <Badge tone="brand">Test</Badge> : null}
                    {b.status === "confirmed" && SYNC[b.sync_status] && <Badge tone={SYNC[b.sync_status]!.tone}>{SYNC[b.sync_status]!.label}</Badge>}
                  </td>
                  <td className="px-4 py-3">{canEdit && b.status === "confirmed" && <BookingActions assistantId={id} bookingId={b.id} />}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}
