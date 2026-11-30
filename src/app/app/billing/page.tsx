import { requireOwner } from "@/lib/auth";
import { formatINR, planFor, priceFor, withGst } from "@/lib/plans";
import { usageFor } from "@/lib/usage";
import { razorpayConfigured } from "@/lib/billing";
import { Badge, Card, Meter, PageHeader } from "@/components/ui";
import { PricingTable } from "@/components/PricingTable";
import { BillingDetails, CancelSubscription } from "@/components/BillingActions";

export const metadata = { title: "Plan & billing" };

const fmtDay = (ms: number) => new Date(ms).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

export default async function BillingPage() {
  const user = await requireOwner();
  const plan = planFor(user.plan);
  const usage = usageFor(user);
  const cycle = user.billing_cycle || "monthly";
  const paid = plan.id !== "free";
  const cancelling = user.subscription_status === "cancelling";
  const periodEnd = user.current_period_end ? fmtDay(user.current_period_end) : null;

  let status: { text: string; tone: "green" | "amber" | "slate" | "red" } = { text: "Free plan", tone: "slate" };
  if (paid) {
    if (cancelling) status = { text: periodEnd ? `Cancels on ${periodEnd}` : "Cancels at period end", tone: "amber" };
    else if (user.subscription_status === "pending") status = { text: "Payment retrying — update your payment method", tone: "red" };
    else status = { text: periodEnd ? `Renews on ${periodEnd}` : "Active", tone: "green" };
  }

  return (
    <div className="p-4 sm:p-8 max-w-6xl mx-auto space-y-6">
      <PageHeader
        title="Plan & billing"
        description={`Usage resets on the 1st of each month. Current period: ${new Date(`${usage.month}-01`).toLocaleDateString("en-IN", { month: "long", year: "numeric" })}.`}
      />

      <Card className="p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-lg font-semibold">{plan.name}</h2>
              {paid && <Badge tone="brand">{cycle === "yearly" ? "Yearly" : "Monthly"}</Badge>}
              <Badge tone={status.tone}>{status.text}</Badge>
            </div>
            <p className="text-sm text-slate-500 mt-1">
              {paid
                ? `${formatINR(priceFor(plan, cycle))} ${cycle === "yearly" ? "per year" : "per month"} + 18% GST (${formatINR(withGst(priceFor(plan, cycle)))} charged)`
                : "₹0 — upgrade any time below"}
            </p>
          </div>
          {paid && !cancelling && user.subscription_id && <CancelSubscription periodEnd={periodEnd} />}
        </div>
        <div className="grid sm:grid-cols-3 gap-5 mt-6">
          <Meter label="AI messages" value={usage.messages} max={usage.messageLimit} />
          <Meter label="AI characters" value={usage.assistants} max={usage.assistantLimit} />
          <Meter label="Knowledge sources" value={usage.documents} max={usage.documentLimit} />
        </div>
      </Card>

      <PricingTable
        mode="billing"
        currentPlan={plan.id}
        currentCycle={paid ? cycle : null}
        cancelling={cancelling}
        configured={razorpayConfigured()}
      />

      <Card className="p-6">
        <h2 className="font-semibold">Billing details</h2>
        <p className="text-sm text-slate-500 mt-0.5 mb-4">
          Razorpay emails you a receipt for every payment. Your business name and GSTIN are sent to Razorpay with each new subscription, so
          save them before you subscribe.
        </p>
        <BillingDetails name={user.billing_name || ""} gstin={user.gstin || ""} />
      </Card>
    </div>
  );
}
