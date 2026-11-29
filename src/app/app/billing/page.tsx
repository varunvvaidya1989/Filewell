import { Check } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { PLANS, planFor } from "@/lib/plans";
import { usageFor } from "@/lib/usage";
import { stripeConfigured } from "@/lib/stripe";
import { Badge, Card, Meter, PageHeader } from "@/components/ui";
import { BillingActions } from "@/components/BillingActions";

export const metadata = { title: "Plan & billing" };

export default async function BillingPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const user = await requireUser();
  const { status } = await searchParams;
  const plan = planFor(user.plan);
  const usage = usageFor(user);
  return (
    <div className="p-4 sm:p-8 max-w-5xl mx-auto space-y-6">
      <PageHeader title="Plan & billing" description={`Usage resets monthly. Current period: ${usage.month}.`} />
      {status === "success" && (
        <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          Payment received — your plan will switch to Agency as soon as Stripe confirms the subscription (usually a few seconds). Refresh if it hasn&apos;t updated.
        </p>
      )}
      {status === "cancelled" && <p className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-sm">Checkout cancelled — no charge was made.</p>}

      <Card className="p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-semibold">{plan.name}</h2>
              <Badge tone={plan.id === "pro" ? "brand" : "slate"}>Current plan</Badge>
            </div>
            <p className="text-sm text-slate-500 mt-1">{plan.price} / month</p>
          </div>
          <BillingActions plan={user.plan} hasCustomer={!!user.stripe_customer_id} configured={stripeConfigured()} />
        </div>
        <div className="grid sm:grid-cols-3 gap-5 mt-6">
          <Meter label="AI messages" value={usage.messages} max={usage.messageLimit} />
          <Meter label="Assistants" value={usage.assistants} max={usage.assistantLimit} />
          <Meter label="Knowledge sources" value={usage.documents} max={usage.documentLimit} />
        </div>
        <p className="text-xs text-slate-400 mt-4">
          Tokens this month: {usage.inputTokens.toLocaleString()} in / {usage.outputTokens.toLocaleString()} out
        </p>
      </Card>

      <div className="grid md:grid-cols-2 gap-4">
        {Object.values(PLANS).map((p) => (
          <Card key={p.id} className={`p-6 ${p.id === user.plan ? "ring-2 ring-brand-600 border-brand-600" : ""}`}>
            <h3 className="font-semibold">{p.name}</h3>
            <p className="text-2xl font-semibold mt-2">{p.price}<span className="text-sm text-slate-500 font-normal">/mo</span></p>
            <ul className="mt-4 space-y-2">
              {p.features.map((f) => (
                <li key={f} className="flex gap-2 text-sm text-slate-700"><Check size={16} className="text-brand-600 shrink-0 mt-0.5" /> {f}</li>
              ))}
            </ul>
          </Card>
        ))}
      </div>
    </div>
  );
}
