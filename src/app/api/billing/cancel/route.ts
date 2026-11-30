import { route, json, authedOwner, HttpError } from "@/lib/api";
import { cancelSubscription, RazorpayError } from "@/lib/billing";
import { db } from "@/lib/db";

// Cancels at the end of the paid period; the plan stays active until then.
export const POST = route(async () => {
  const user = await authedOwner();
  if (!user.subscription_id || user.plan === "free") throw new HttpError(400, "You don't have an active subscription");
  try {
    await cancelSubscription(user.subscription_id, true);
  } catch (e) {
    if (e instanceof RazorpayError) throw new HttpError(502, `Razorpay: ${e.message}`);
    throw e;
  }
  db().prepare("UPDATE users SET subscription_status = 'cancelling' WHERE id = ?").run(user.id);
  return json({ ok: true });
});
