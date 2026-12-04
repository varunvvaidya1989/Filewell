import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { requireOwner } from "@/lib/auth";
import { db } from "@/lib/db";
import { getTicket, markSeen, ticketMessages } from "@/lib/support-store";
import { ticketRef } from "@/lib/support";
import { Card } from "@/components/ui";
import { SupportThread } from "@/components/SupportThread";
import { ReplyBox } from "@/components/Support";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const t = getTicket((await params).id);
  return { title: t ? `${ticketRef(t.number)} · Help & support` : "Help & support" };
}

export default async function SupportTicketPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireOwner();
  const ticket = getTicket(id);
  // Only the agency that opened it sees it here (staff use Admin → Support).
  if (!ticket || ticket.user_id !== user.id) notFound();
  markSeen(ticket, false);
  const assistant = ticket.assistant_id ? (db().prepare("SELECT name FROM assistants WHERE id = ?").get(ticket.assistant_id) as { name: string } | undefined) : undefined;
  return (
    <div className="p-4 sm:p-8 max-w-3xl mx-auto space-y-4">
      <Link href="/app/support" className="inline-flex items-center gap-1 min-h-11 sm:min-h-6 text-xs text-slate-600 hover:text-slate-900">
        <ChevronLeft size={14} /> All requests
      </Link>
      <SupportThread ticket={ticket} messages={ticketMessages(ticket.id)} viewer="customer" assistantName={assistant?.name} />
      <Card className="p-4 sm:p-5">
        <ReplyBox ticketId={ticket.id} status={ticket.status} staff={false} />
      </Card>
    </div>
  );
}
