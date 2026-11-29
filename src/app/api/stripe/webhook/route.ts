import type Stripe from "stripe";
import { getStripe, setPlanFromSubscription } from "@/lib/stripe";

export const runtime = "nodejs";

export async function POST(req: Request) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) return new Response("Webhook secret not configured", { status: 500 });
  const sig = req.headers.get("stripe-signature");
  const body = await req.text();
  const stripe = getStripe();
  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(body, sig || "", secret);
  } catch (e) {
    return new Response(`Invalid signature: ${e instanceof Error ? e.message : ""}`, { status: 400 });
  }
  try {
    switch (event.type) {
      case "checkout.session.completed": {
        const s = event.data.object as Stripe.Checkout.Session;
        if (s.subscription) {
          const sub = await stripe.subscriptions.retrieve(typeof s.subscription === "string" ? s.subscription : s.subscription.id);
          if (!sub.metadata?.userId && s.client_reference_id) sub.metadata = { ...sub.metadata, userId: s.client_reference_id };
          setPlanFromSubscription(sub);
        }
        break;
      }
      case "customer.subscription.created":
      case "customer.subscription.updated":
      case "customer.subscription.deleted":
        setPlanFromSubscription(event.data.object as Stripe.Subscription);
        break;
    }
  } catch (e) {
    console.error("[stripe webhook]", e);
    return new Response("Handler error", { status: 500 });
  }
  return new Response("ok");
}
