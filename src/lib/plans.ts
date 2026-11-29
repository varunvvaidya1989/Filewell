export type PlanId = "free" | "pro";

export type Plan = {
  id: PlanId;
  name: string;
  price: string;
  messagesPerMonth: number;
  assistants: number;
  documents: number;
  whiteLabel: boolean;
  features: string[];
};

export const PLANS: Record<PlanId, Plan> = {
  free: {
    id: "free",
    name: "Starter",
    price: "$0",
    messagesPerMonth: 100,
    assistants: 1,
    documents: 10,
    whiteLabel: false,
    features: ["1 assistant", "100 AI messages / month", "10 knowledge-base sources", "Embeddable widget", "Conversation history"],
  },
  pro: {
    id: "pro",
    name: "Agency",
    price: "$49",
    messagesPerMonth: 5000,
    assistants: 25,
    documents: 500,
    whiteLabel: true,
    features: [
      "25 client assistants",
      "5,000 AI messages / month",
      "500 knowledge-base sources",
      "Full white-label (remove Filewell branding)",
      "Custom colors, logo & name per client",
      "Admin conversation inbox",
    ],
  },
};

export const planFor = (id: string | null | undefined): Plan => PLANS[(id as PlanId) in PLANS ? (id as PlanId) : "free"];
