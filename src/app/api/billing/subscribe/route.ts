import { z } from "zod";
import { route, json, authedOwner, HttpError } from "@/lib/api";
import { createSubscription, razorpayConfigured, RazorpayError } from "@/lib/billing";
import { PLANS, priceFor, withGst } from "@/lib/plans";
import { db } from "@/lib/db";

const schema = z.object({ plan: z.enum(["growth", "agency"]), cycle: z.enum(["monthly", "yearly"]) });

// Creates a Razorpay subscription; the browser then opens Razorpay Checkout with its id.
export const POST = route(async (req) => {
  const user = await authedOwner();
  if (!razorpayConfigured()) throw new HttpError(503, "Payments aren't configured yet. Set the RAZORPAY_* variables (see README).");
  const { plan, cycle } = schema.parse(await req.json());
  if (user.plan === plan && user.billing_cycle === cycle && user.subscription_status !== "cancelling")
    throw new HttpError(400, `You're already on ${PLANS[plan].name} (${cycle}).`);
  try {
    const sub = await createSubscription(user, plan, cycle);
    db().prepare("UPDATE users SET pending_subscription_id = ? WHERE id = ?").run(sub.id, user.id);
    return json({
      subscriptionId: sub.id,
      keyId: process.env.RAZORPAY_KEY_ID,
      description: `${PLANS[plan].name} plan · ${cycle === "yearly" ? "yearly" : "monthly"} · ₹${withGst(priceFor(PLANS[plan], cycle))} incl. GST`,
      prefill: { name: user.billing_name || user.name, email: user.email },
    });
  } catch (e) {
    if (e instanceof RazorpayError) throw new HttpError(502, `Razorpay: ${e.message}`);
    throw e;
  }
});
