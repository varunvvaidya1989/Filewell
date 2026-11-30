"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check } from "lucide-react";
import { PLANS, formatINR, priceFor, withGst, type Cycle, type PlanId } from "@/lib/plans";
import { api } from "@/lib/client";
import { cx } from "./ui";

type RazorpayHandlerResponse = { razorpay_payment_id: string; razorpay_subscription_id: string; razorpay_signature: string };
type RazorpayCtor = new (opts: Record<string, unknown>) => { open: () => void; on: (e: string, cb: (r: { error?: { description?: string } }) => void) => void };

function loadCheckout(): Promise<RazorpayCtor> {
  const w = window as unknown as { Razorpay?: RazorpayCtor };
  if (w.Razorpay) return Promise.resolve(w.Razorpay);
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://checkout.razorpay.com/v1/checkout.js";
    s.onload = () => (w.Razorpay ? resolve(w.Razorpay) : reject(new Error("Razorpay failed to load")));
    s.onerror = () => reject(new Error("Couldn't load Razorpay Checkout. Check your connection and try again."));
    document.body.appendChild(s);
  });
}

export function PricingTable(
  props:
    | { mode: "landing"; signedIn: boolean }
    | { mode: "billing"; currentPlan: PlanId; currentCycle: Cycle | null; cancelling: boolean; configured: boolean },
) {
  const router = useRouter();
  const [cycle, setCycle] = useState<Cycle>(props.mode === "billing" && props.currentCycle ? props.currentCycle : "monthly");
  const [busy, setBusy] = useState<PlanId | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function subscribe(plan: PlanId) {
    setError("");
    setNotice("");
    setBusy(plan);
    try {
      const sub = await api<{ subscriptionId: string; keyId: string; description: string; prefill: Record<string, string> }>("/api/billing/subscribe", {
        method: "POST",
        json: { plan, cycle },
      });
      const Razorpay = await loadCheckout();
      const rzp = new Razorpay({
        key: sub.keyId,
        subscription_id: sub.subscriptionId,
        name: "Filewell",
        description: sub.description,
        prefill: sub.prefill,
        theme: { color: "#4f46e5" },
        handler: async (r: RazorpayHandlerResponse) => {
          try {
            await api("/api/billing/verify", { method: "POST", json: r });
            setNotice(`You're on ${PLANS[plan].name} now. Razorpay will email you a payment receipt.`);
            router.refresh();
          } catch (e) {
            setError((e as Error).message);
          }
          setBusy(null);
        },
        modal: { ondismiss: () => setBusy(null) },
      });
      rzp.on("payment.failed", (r) => setError(r.error?.description || "Payment failed. Please try another method."));
      rzp.open();
    } catch (e) {
      setError((e as Error).message);
      setBusy(null);
    }
  }

  return (
    <div>
      <div className="flex justify-center">
        <div className="inline-flex items-center rounded-full border border-slate-200 bg-white p-1 shadow-sm">
          {(["monthly", "yearly"] as Cycle[]).map((c) => (
            <button
              key={c}
              onClick={() => setCycle(c)}
              aria-pressed={cycle === c}
              className={cx(
                "rounded-full px-4 min-h-11 sm:min-h-9 text-sm font-medium transition-colors duration-200",
                cycle === c ? "bg-slate-900 text-white" : "text-slate-600 hover:text-slate-900",
              )}
            >
              {c === "monthly" ? "Monthly" : "Yearly"}
              {c === "yearly" && <span className={cx("ml-1.5 text-xs", cycle === c ? "text-emerald-300" : "text-emerald-700")}>2 months free</span>}
            </button>
          ))}
        </div>
      </div>

      <div className="mt-8 grid md:grid-cols-3 gap-5">
        {Object.values(PLANS).map((p) => {
          const featured = p.id === "agency";
          const price = priceFor(p, cycle);
          const isCurrent = props.mode === "billing" && props.currentPlan === p.id && (p.id === "free" || props.currentCycle === cycle);
          return (
            <div
              key={p.id}
              className={cx(
                "relative rounded-2xl border bg-white p-6 flex flex-col",
                featured ? "border-brand-600 ring-4 ring-brand-100 shadow-lg" : "border-slate-200",
              )}
            >
              {featured && (
                <span className="absolute -top-3 left-6 rounded-full bg-brand-600 text-white text-xs px-2.5 py-1 font-medium">Best for agencies</span>
              )}
              <h3 className="text-lg font-semibold">{p.name}</h3>
              <p className="text-sm text-slate-500">{p.tagline}</p>
              <div className="mt-5 flex items-baseline gap-1">
                <span className="text-4xl font-semibold tracking-tight">{formatINR(price)}</span>
                <span className="text-slate-500 text-sm">{p.id === "free" ? "forever" : cycle === "yearly" ? "/year" : "/month"}</span>
              </div>
              <p className="mt-1 text-xs text-slate-500 min-h-8">
                {p.id === "free" ? (
                  "No card needed"
                ) : (
                  <>
                    + 18% GST · {formatINR(withGst(price))} total
                    {cycle === "yearly" && (
                      <>
                        <br />
                        {formatINR(Math.round(p.yearly / 12))}/month equivalent · save {formatINR(p.monthly * 12 - p.yearly)}
                      </>
                    )}
                  </>
                )}
              </p>
              <ul className="mt-5 space-y-2.5 flex-1">
                {p.features.map((f) => (
                  <li key={f} className="flex items-start gap-2 text-sm text-slate-700">
                    <Check size={16} className="text-brand-600 mt-0.5 shrink-0" /> {f}
                  </li>
                ))}
              </ul>
              <div className="mt-6">
                {props.mode === "landing" ? (
                  <Link
                    href={props.signedIn ? (p.id === "free" ? "/app" : "/app/billing") : "/signup"}
                    className={cx(
                      "block w-full rounded-lg py-3 text-center text-sm font-medium transition-colors duration-200",
                      featured ? "bg-brand-600 text-white hover:bg-brand-700" : "border border-slate-200 hover:bg-slate-50",
                    )}
                  >
                    {p.id === "free" ? "Start free" : `Get ${p.name}`}
                  </Link>
                ) : isCurrent ? (
                  <div className="w-full rounded-lg py-2.5 text-center text-sm font-medium bg-slate-100 text-slate-600">
                    {props.cancelling ? "Current plan · cancelling" : "Current plan"}
                  </div>
                ) : p.id === "free" ? (
                  <div className="w-full rounded-lg py-2.5 text-center text-xs text-slate-500">Cancel your plan to return to Free</div>
                ) : (
                  <button
                    onClick={() => subscribe(p.id)}
                    disabled={!!busy || !props.configured}
                    className={cx(
                      "w-full rounded-lg py-3 text-sm font-medium transition-colors duration-200 disabled:opacity-50",
                      featured ? "bg-brand-600 text-white hover:bg-brand-700" : "border border-slate-200 hover:bg-slate-50",
                    )}
                  >
                    {busy === p.id ? "Opening Razorpay…" : props.currentPlan === "free" ? `Upgrade to ${p.name}` : `Switch to ${p.name} (${cycle})`}
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <p className="mt-6 text-center text-xs text-slate-500">
        Prices in Indian Rupees, exclusive of 18% GST. Pay by UPI Autopay, debit/credit card or netbanking via Razorpay. Cancel anytime.
      </p>
      {props.mode === "billing" && !props.configured && (
        <p className="mt-3 text-center text-xs text-amber-700">Payments aren&apos;t configured on this server yet. Set the RAZORPAY_* variables (see README).</p>
      )}
      {notice && <p className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</p>}
      {error && <p className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
    </div>
  );
}
