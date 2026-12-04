import Link from "next/link";
import { UserPlus } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { can, requireAssistantPage } from "@/lib/access";
import { listLeads } from "@/lib/leads";
import { Badge, Card, EmptyState, fmtDate } from "@/components/ui";
import { LeadStatus } from "@/components/LeadStatus";

export default async function LeadsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser();
  const { assistant: a, ctx } = requireAssistantPage(user, id, "inbox");
  const leads = listLeads(id);
  const canEdit = can(ctx, "reply");

  return (
    <div className="p-4 sm:p-8 max-w-6xl w-full mx-auto">
      <div className="mb-4">
        <h2 className="text-lg font-semibold">Leads and callbacks</h2>
        <p className="text-sm text-slate-500">
          Details customers shared with {a.character_name} when they wanted a follow-up or asked the team to call back.
          {a.mode !== "agentic" && " Turn on Actions (Actions → Mode & playbook) to start collecting them."}
        </p>
      </div>
      {!leads.length ? (
        <EmptyState icon={<UserPlus size={22} />} title="No leads yet">
          When a customer leaves their details or asks for a callback, they appear here.
        </EmptyState>
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-slate-500 border-b border-slate-200">
              <tr>
                <th className="px-4 py-2.5 font-medium">Customer</th>
                <th className="px-4 py-2.5 font-medium">Contact</th>
                <th className="px-4 py-2.5 font-medium">Wants</th>
                <th className="px-4 py-2.5 font-medium whitespace-nowrap">When</th>
                <th className="px-4 py-2.5 font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {leads.map((l) => (
                <tr key={l.id} className="border-b border-slate-100 last:border-0 align-top">
                  <td className="px-4 py-3">
                    <span className="font-medium">{l.name || "—"}</span>
                    {l.kind === "callback" && (
                      <span className="ml-2">
                        <Badge tone="amber">Callback</Badge>
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    {l.phone && <div>{l.phone}</div>}
                    {l.email && <div className="text-slate-500">{l.email}</div>}
                  </td>
                  <td className="px-4 py-3 min-w-48">
                    {l.interest && <div>{l.interest}</div>}
                    {l.note && <div className="text-slate-500">{l.note}</div>}
                    {l.conversation_id && (
                      <Link href={`/app/a/${id}/conversations?c=${l.conversation_id}`} className="text-xs text-brand-700 hover:underline">
                        Open conversation
                      </Link>
                    )}
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap text-slate-500">{fmtDate(l.created_at)}</td>
                  <td className="px-4 py-3">
                    <LeadStatus assistantId={id} leadId={l.id} status={l.status} canEdit={canEdit} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}
