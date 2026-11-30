import { requireOwner } from "@/lib/auth";
import { listAssistants } from "@/lib/assistants";
import { clientSeatsUsed, listClients, listPendingInvites } from "@/lib/clients";
import { planFor } from "@/lib/plans";
import { PageHeader } from "@/components/ui";
import { ClientsManager } from "@/components/ClientsManager";

export const metadata = { title: "Clients" };

export default async function ClientsPage() {
  const owner = await requireOwner();
  const plan = planFor(owner.plan);
  return (
    <div className="p-4 sm:p-8 max-w-5xl mx-auto">
      <PageHeader
        title="Clients"
        description="Give the businesses you work for their own login, so they can update their assistant's knowledge and read its conversations."
      />
      <ClientsManager
        assistants={listAssistants(owner.id).map((a) => ({ id: a.id, name: a.name }))}
        clients={listClients(owner.id)}
        invites={listPendingInvites(owner.id)}
        seats={{ used: clientSeatsUsed(owner.id), limit: plan.clientLogins }}
        planName={plan.name}
      />
    </div>
  );
}
