import { z } from "zod";
import { route, json, authedOwner, HttpError } from "@/lib/api";
import { applySubscription, fetchSubscription, verifyCheckoutSignature } from "@/lib/billing";

const schema = z.object({
  razorpay_payment_id: z.string().min(1),
  razorpay_subscription_id: z.string().min(1),
  razorpay_signature: z.string().min(1),
});

// Called by the Checkout success handler. Verifies the signature, then reads the
// subscription from Razorpay (never trusting the browser) and applies it.
export const POST = route(async (req) => {
  const user = await authedOwner();
  const body = schema.parse(await req.json());
  if (!verifyCheckoutSignature(body.razorpay_payment_id, body.razorpay_subscription_id, body.razorpay_signature))
    throw new HttpError(400, "Payment signature didn't match. If you were charged, it will be applied automatically within a few minutes.");
  const sub = await fetchSubscription(body.razorpay_subscription_id);
  if (sub.notes?.userId !== user.id) throw new HttpError(403, "This subscription belongs to another account");
  const result = applySubscription(sub);
  return json({ ok: true, plan: result?.plan, status: sub.status });
});
