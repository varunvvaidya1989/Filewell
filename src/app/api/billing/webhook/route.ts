import { applySubscription, verifyWebhookSignature, type RazorpaySubscription } from "@/lib/billing";

export const runtime = "nodejs";

// Razorpay webhook: subscription.authenticated / activated / charged / pending / halted / cancelled / completed …
export async function POST(req: Request) {
  const raw = await req.text();
  const sig = req.headers.get("x-razorpay-signature") || "";
  if (!verifyWebhookSignature(raw, sig)) return new Response("Invalid signature", { status: 400 });
  try {
    const event = JSON.parse(raw) as { event: string; payload?: { subscription?: { entity?: RazorpaySubscription } } };
    const sub = event.payload?.subscription?.entity;
    if (event.event.startsWith("subscription.") && sub) applySubscription(sub);
  } catch (e) {
    console.error("[razorpay webhook]", e);
    return new Response("Handler error", { status: 500 });
  }
  return new Response("ok");
}
