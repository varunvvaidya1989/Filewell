import "server-only";
import crypto from "node:crypto";
import { db, type User } from "./db";
import { PAID_PLANS, PLANS, type Cycle, type PlanId } from "./plans";
import { getProfile } from "./profile-store";

/**
 * Razorpay Subscriptions (INR). Server-side only.
 * Flow: create subscription → customer authorises it in Razorpay Checkout (card / UPI Autopay / e-mandate)
 * → we verify the checkout signature → webhooks keep the plan in sync on every renewal, failure or cancellation.
 */

const API = () => (process.env.RAZORPAY_API_BASE || "https://api.razorpay.com/v1").replace(/\/$/, "");

export const razorpayConfigured = () =>
  Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET && PAID_PLANS.every((p) => planIdFor(p, "monthly")));

const ENV_PLAN: Record<Exclude<PlanId, "free">, Record<Cycle, string>> = {
  growth: { monthly: "RAZORPAY_PLAN_GROWTH_MONTHLY", yearly: "RAZORPAY_PLAN_GROWTH_YEARLY" },
  agency: { monthly: "RAZORPAY_PLAN_AGENCY_MONTHLY", yearly: "RAZORPAY_PLAN_AGENCY_YEARLY" },
};

export function planIdFor(plan: PlanId, cycle: Cycle): string | undefined {
  if (plan === "free") return undefined;
  return process.env[ENV_PLAN[plan][cycle]] || undefined;
}

/** Which plan/cycle a Razorpay plan_id belongs to. */
export function lookupPlanId(razorpayPlanId: string): { plan: PlanId; cycle: Cycle } | null {
  for (const plan of PAID_PLANS as Exclude<PlanId, "free">[])
    for (const cycle of ["monthly", "yearly"] as Cycle[]) if (planIdFor(plan, cycle) === razorpayPlanId) return { plan, cycle };
  return null;
}

export class RazorpayError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

async function rzp<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
  const auth = Buffer.from(`${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`).toString("base64");
  const res = await fetch(`${API()}${path}`, {
    method,
    headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as { error?: { description?: string } };
  if (!res.ok) throw new RazorpayError(res.status, data.error?.description || `Razorpay request failed (${res.status})`);
  return data as T;
}

export type RazorpaySubscription = {
  id: string;
  plan_id: string;
  status: "created" | "authenticated" | "active" | "pending" | "halted" | "cancelled" | "completed" | "expired";
  current_end?: number | null;
  ended_at?: number | null;
  short_url?: string;
  notes?: Record<string, string>;
};

/**
 * Notes attached to the subscription for GST invoices: legal name, GSTIN, and the billing address
 * (its state is the place of supply). Razorpay allows 15 notes of up to 256 characters each.
 */
export function invoiceNotes(user: User, plan: PlanId, cycle: Cycle): Record<string, string> {
  const p = getProfile(user);
  const address = [p.address_line1, p.address_line2, p.city, p.state && `${p.state} ${p.postal_code}`.trim(), p.country].filter(Boolean).join(", ");
  return {
    userId: user.id,
    email: user.email,
    plan,
    cycle,
    gstin: user.gstin || "",
    billing_name: user.billing_name || p.business_name || user.name || "",
    phone: p.phone,
    address: p.address_line1 ? address.slice(0, 256) : "",
    state: p.state,
  };
}

export function createSubscription(user: User, plan: PlanId, cycle: Cycle) {
  const planId = planIdFor(plan, cycle);
  if (!planId) throw new RazorpayError(400, `The ${PLANS[plan].name} ${cycle} plan isn't configured on this server.`);
  return rzp<RazorpaySubscription>("POST", "/subscriptions", {
    plan_id: planId,
    // Number of billing cycles before the subscription ends: 10 years either way.
    total_count: cycle === "yearly" ? 10 : 120,
    customer_notify: 1,
    notes: invoiceNotes(user, plan, cycle),
  });
}

export const fetchSubscription = (id: string) => rzp<RazorpaySubscription>("GET", `/subscriptions/${encodeURIComponent(id)}`);

export const cancelSubscription = (id: string, atCycleEnd: boolean) =>
  rzp<RazorpaySubscription>("POST", `/subscriptions/${encodeURIComponent(id)}/cancel`, { cancel_at_cycle_end: atCycleEnd ? 1 : 0 });

const safeEqual = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

/** Checkout handler signature: HMAC_SHA256(payment_id + "|" + subscription_id, key_secret). */
export function verifyCheckoutSignature(paymentId: string, subscriptionId: string, signature: string) {
  const expected = crypto.createHmac("sha256", process.env.RAZORPAY_KEY_SECRET || "").update(`${paymentId}|${subscriptionId}`).digest("hex");
  return safeEqual(expected, signature);
}

/** Webhook signature: HMAC_SHA256(raw body, webhook secret), sent as X-Razorpay-Signature. */
export function verifyWebhookSignature(rawBody: string, signature: string) {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
  if (!secret) return false;
  const expected = crypto.createHmac("sha256", secret).update(rawBody).digest("hex");
  return safeEqual(expected, signature);
}

const ACTIVE = new Set(["authenticated", "active", "pending"]);
const ENDED = new Set(["halted", "cancelled", "completed", "expired"]);

/**
 * Apply a subscription's latest state to its user. Idempotent; safe to call from both
 * the checkout verification and every webhook.
 */
export function applySubscription(sub: RazorpaySubscription): { userId: string; plan: string } | null {
  const conn = db();
  const userId = sub.notes?.userId;
  const user = (
    userId
      ? conn.prepare("SELECT * FROM users WHERE id = ?").get(userId)
      : conn.prepare("SELECT * FROM users WHERE subscription_id = ?").get(sub.id)
  ) as User | undefined;
  if (!user) return null;
  const mapped = lookupPlanId(sub.plan_id);
  const periodEnd = sub.current_end ? sub.current_end * 1000 : null;

  if (ACTIVE.has(sub.status) && mapped) {
    // Only move the account onto a different subscription if it is the one the user just checked out,
    // or the account has no live subscription. This ignores late events from replaced subscriptions.
    const hasLive = !!user.subscription_id && user.plan !== "free" && ACTIVE.has(user.subscription_status || "");
    if (user.subscription_id !== sub.id && hasLive && user.pending_subscription_id !== sub.id) return { userId: user.id, plan: user.plan };
    const previous = user.subscription_id && user.subscription_id !== sub.id ? user.subscription_id : null;
    conn
      .prepare(
        "UPDATE users SET plan = ?, billing_cycle = ?, subscription_id = ?, subscription_status = ?, current_period_end = ?, pending_subscription_id = NULL WHERE id = ?",
      )
      .run(
        mapped.plan,
        mapped.cycle,
        sub.id,
        // Keep our "cancelling" marker: Razorpay reports "active" until a cancel-at-cycle-end takes effect.
        user.subscription_id === sub.id && user.subscription_status === "cancelling" ? "cancelling" : sub.status,
        periodEnd,
        user.id,
      );
    // Switching plans creates a new subscription; stop billing the old one.
    if (previous) cancelSubscription(previous, false).catch((e) => console.error("[billing] could not cancel old subscription", previous, e));
    return { userId: user.id, plan: mapped.plan };
  }

  if (ENDED.has(sub.status) && user.subscription_id === sub.id) {
    conn
      .prepare("UPDATE users SET plan = 'free', billing_cycle = NULL, subscription_status = ?, current_period_end = NULL WHERE id = ?")
      .run(sub.status, user.id);
    return { userId: user.id, plan: "free" };
  }
  return { userId: user.id, plan: user.plan };
}

export { GSTIN_RE } from "./profile";
