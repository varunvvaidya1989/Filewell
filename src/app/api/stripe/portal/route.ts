import { route, json, authed, HttpError } from "@/lib/api";
import { getStripe, appUrl } from "@/lib/stripe";

export const POST = route(async () => {
  const user = await authed();
  if (!user.stripe_customer_id) throw new HttpError(400, "No billing account yet");
  const session = await getStripe().billingPortal.sessions.create({
    customer: user.stripe_customer_id,
    return_url: `${appUrl()}/app/billing`,
  });
  return json({ url: session.url });
});
