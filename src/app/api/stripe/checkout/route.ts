import { route, json, authed, HttpError } from "@/lib/api";
import { getStripe, stripeConfigured, appUrl } from "@/lib/stripe";
import { db } from "@/lib/db";

export const POST = route(async () => {
  const user = await authed();
  if (!stripeConfigured()) throw new HttpError(503, "Stripe isn't configured yet. Set STRIPE_SECRET_KEY and STRIPE_PRICE_ID.");
  if (user.plan === "pro") throw new HttpError(400, "You're already on the Agency plan");
  const stripe = getStripe();
  let customerId = user.stripe_customer_id;
  if (!customerId) {
    const c = await stripe.customers.create({ email: user.email, name: user.name || undefined, metadata: { userId: user.id } });
    customerId = c.id;
    db().prepare("UPDATE users SET stripe_customer_id = ? WHERE id = ?").run(customerId, user.id);
  }
  const session = await stripe.checkout.sessions.create({
    mode: "subscription",
    customer: customerId,
    client_reference_id: user.id,
    line_items: [{ price: process.env.STRIPE_PRICE_ID!, quantity: 1 }],
    subscription_data: { metadata: { userId: user.id } },
    allow_promotion_codes: true,
    success_url: `${appUrl()}/app/billing?status=success`,
    cancel_url: `${appUrl()}/app/billing?status=cancelled`,
  });
  return json({ url: session.url });
});
