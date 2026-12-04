import { Sidebar } from "@/components/Sidebar";
import { requireUser } from "@/lib/auth";
import { planFor } from "@/lib/plans";
import { usageFor } from "@/lib/usage";
import { unreadTickets } from "@/lib/support-store";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const usage = usageFor(user);
  return (
    <div className="hh-app min-h-screen bg-slate-50/50">
      <Sidebar
        email={user.email}
        name={user.name}
        isAdmin={user.role === "admin"}
        isClient={user.account_type === "client"}
        planName={planFor(user.plan).name}
        paid={planFor(user.plan).id === "agency"}
        usage={{ messages: usage.messages, messageLimit: usage.messageLimit }}
        supportUnread={user.account_type === "client" ? 0 : unreadTickets(user.id)}
      />
      <main className="lg:pl-64">{children}</main>
    </div>
  );
}
