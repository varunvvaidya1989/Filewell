import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { getProfile } from "@/lib/profile-store";
import { formatPhone, BUSINESS_TYPES, type BusinessType } from "@/lib/profile";
import { getTicket, markSeen, ticketMessages } from "@/lib/support-store";
import { planFor } from "@/lib/plans";
import { getUserById, requireAdmin } from "@/lib/auth";
import { Card } from "@/components/ui";
import { SupportThread } from "@/components/SupportThread";
import { ReplyBox } from "@/components/Support";

export const dynamic = "force-dynamic";

export default async function AdminSupportTicket({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requireAdmin();
  const ticket = getTicket(id);
  if (!ticket) notFound();
  markSeen(ticket, true);
  const owner = getUserById(ticket.user_id);
  const profile = owner ? getProfile(owner) : null;
  const assistant = ticket.assistant_id ? (db().prepare("SELECT name FROM assistants WHERE id = ?").get(ticket.assistant_id) as { name: string } | undefined) : undefined;
  return (
    <div className="grid lg:grid-cols-[1fr_280px] gap-6 items-start">
      <div className="space-y-4 min-w-0">
        <Link href="/admin/support" className="text-sm text-slate-500 hover:text-slate-800">
          ← All requests
        </Link>
        <SupportThread ticket={ticket} messages={ticketMessages(ticket.id)} viewer="staff" assistantName={assistant?.name} customerName={owner?.name || owner?.email} />
        <Card className="p-4 sm:p-5">
          <ReplyBox ticketId={ticket.id} status={ticket.status} staff />
        </Card>
      </div>
      {owner && profile && (
        <Card className="p-5 text-sm space-y-3 lg:mt-9">
          <h2 className="font-semibold">Customer</h2>
          <dl className="space-y-2">
            <div>
              <dt className="text-xs text-slate-500">Name</dt>
              <dd>{owner.name || "—"}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Email</dt>
              <dd className="break-all">{owner.email}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Mobile</dt>
              <dd>{profile.phone ? formatPhone(profile.phone) : "—"}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Business</dt>
              <dd>
                {profile.business_name || "—"}
                {profile.business_type && <span className="text-slate-500"> · {BUSINESS_TYPES[profile.business_type as BusinessType]?.label}</span>}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Plan</dt>
              <dd>{planFor(owner.plan).name}</dd>
            </div>
          </dl>
        </Card>
      )}
    </div>
  );
}
