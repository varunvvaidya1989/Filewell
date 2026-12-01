/**
 * Plans and Indian (INR) pricing. Prices are per month, exclusive of 18% GST.
 * Yearly billing = 10 x monthly (2 months free). Edit here to change tiers.
 */

export type PlanId = "free" | "growth" | "agency";
export type Cycle = "monthly" | "yearly";

export const GST_RATE = 0.18;

export type Plan = {
  id: PlanId;
  name: string;
  tagline: string;
  /** Monthly price in rupees, excluding GST. */
  monthly: number;
  /** Yearly price in rupees, excluding GST. */
  yearly: number;
  messagesPerMonth: number;
  assistants: number;
  documents: number;
  whiteLabel: boolean;
  whatsapp: boolean;
  /** Client logins: people outside the account who can edit knowledge or read the inbox. */
  clientLogins: number;
  /** Agentic mode: the assistant can use tools (lead capture, hand-off, bookings…). */
  agentic: boolean;
  /** Most model steps in one agentic turn. */
  maxSteps: number;
  /** "advanced" agent model (Opus) allowed. */
  advancedModel: boolean;
  /** Fair-use ceiling on model cost per month, in rupees. At 80% the owner is alerted; at 100% assistants answer in RAG mode. */
  modelCostCeilingInr: number;
  features: string[];
};

export const PLANS: Record<PlanId, Plan> = {
  free: {
    id: "free",
    name: "Free",
    tagline: "Try it with one client",
    monthly: 0,
    yearly: 0,
    messagesPerMonth: 100,
    assistants: 1,
    documents: 10,
    whiteLabel: false,
    whatsapp: false,
    clientLogins: 0,
    agentic: false,
    maxSteps: 0,
    advancedModel: false,
    modelCostCeilingInr: 300,
    features: ["1 AI character", "100 AI messages / month", "10 knowledge sources", "Embeddable website widget", "Conversation inbox"],
  },
  growth: {
    id: "growth",
    name: "Growth",
    tagline: "For freelancers and small agencies",
    monthly: 1499,
    yearly: 14990,
    messagesPerMonth: 1500,
    assistants: 5,
    documents: 100,
    whiteLabel: false,
    whatsapp: true,
    clientLogins: 5,
    agentic: true,
    maxSteps: 5,
    advancedModel: false,
    modelCostCeilingInr: 1200,
    features: ["5 AI characters", "1,500 AI messages / month", "100 knowledge sources", "WhatsApp channel for every character", "5 client logins", "Custom avatar, colours & personality"],
  },
  agency: {
    id: "agency",
    name: "Agency",
    tagline: "Resell under your own brand",
    monthly: 3999,
    yearly: 39990,
    messagesPerMonth: 6000,
    assistants: 25,
    documents: 500,
    whiteLabel: true,
    whatsapp: true,
    clientLogins: 50,
    agentic: true,
    maxSteps: 6,
    advancedModel: true,
    modelCostCeilingInr: 3200,
    features: [
      "25 AI characters",
      "6,000 AI messages / month",
      "500 knowledge sources",
      "Full white-label (no Filewell branding)",
      "50 client logins",
      "Everything in Growth",
    ],
  },
};

export const PAID_PLANS: PlanId[] = ["growth", "agency"];

/** Accepts legacy "pro" (pre-INR) as Agency. */
export const planFor = (id: string | null | undefined): Plan => {
  if (id === "pro") return PLANS.agency;
  return PLANS[(id && id in PLANS ? id : "free") as PlanId];
};

export const isPaidPlan = (id: string | null | undefined) => planFor(id).id !== "free";

export const priceFor = (plan: Plan, cycle: Cycle) => (cycle === "yearly" ? plan.yearly : plan.monthly);

/** Amount actually charged, including GST, in rupees (2 decimals). */
export const withGst = (rupees: number) => Math.round(rupees * (1 + GST_RATE) * 100) / 100;

/** Amount in paise (what Razorpay expects). */
export const toPaise = (rupees: number) => Math.round(rupees * 100);

const inr0 = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });
const inr2 = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** ₹1,499 — whole rupees use no decimals, otherwise two. */
export const formatINR = (rupees: number) => (Number.isInteger(rupees) ? inr0 : inr2).format(rupees);

/**
 * List prices in US dollars per million tokens (Anthropic first-party; the Vercel AI Gateway passes them through).
 * Models not listed are recorded with cost 0. Update when prices change.
 */
export const MODEL_PRICES: Record<string, { input: number; output: number; cacheRead: number; cacheWrite: number }> = {
  "anthropic/claude-opus-5.5": { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
  "anthropic/claude-sonnet-5.5": { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
  "anthropic/claude-haiku-5.5": { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 },
};

/** Rupees per US dollar for the fair-use ceiling. */
export const usdToInr = () => Number(process.env.USD_INR) || 88;
