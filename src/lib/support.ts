import { z } from "zod";

/**
 * Help & support requests from agency owners to the HelpHai team. Shared by the forms (browser) and
 * the API (server). Storage and the workflow are in support-store.ts.
 */

export const CATEGORIES = {
  question: { label: "Question or problem", hint: "Something isn't working, or you're not sure how to do something" },
  billing: { label: "Billing", hint: "Payments, invoices, GST or your plan" },
  feedback: { label: "Feedback & ideas", hint: "What you like, what's missing, what to build next" },
  grievance: { label: "Complaint / grievance", hint: "A formal complaint, including about your personal data" },
} as const;
export type Category = keyof typeof CATEGORIES;

export const STATUSES = {
  open: { label: "Waiting on HelpHai", staffLabel: "Needs reply", tone: "amber" },
  answered: { label: "Replied", staffLabel: "Waiting on customer", tone: "brand" },
  resolved: { label: "Resolved", staffLabel: "Resolved", tone: "green" },
} as const;
export type Status = keyof typeof STATUSES;

/** Grievances: acknowledged at once (the automatic reply) and resolved within this many days. */
export const GRIEVANCE_DAYS = 15;
export const GRIEVANCE_OFFICER_EMAIL = "privacy@helphai.in";
/** For people who can't sign in. The only HelpHai address set up so far; change here if a support@ inbox is added. */
export const SUPPORT_EMAIL = "privacy@helphai.in";

export const ticketRef = (n: number) => `HH-${n}`;
export const grievanceDue = (createdAt: number) => createdAt + GRIEVANCE_DAYS * 86_400_000;

export const newTicketSchema = z
  .object({
    category: z.enum(Object.keys(CATEGORIES) as [Category, ...Category[]], { message: "Choose what this is about" }),
    subject: z.string().trim().min(4, "Add a short subject").max(120),
    message: z.string().trim().min(10, "Tell us a little more (at least a sentence)").max(5000),
    assistant_id: z.string().trim().max(40).optional().default(""),
    rating: z.number().int().min(1).max(5).nullable().optional().default(null),
  })
  .transform((t) => ({ ...t, rating: t.category === "feedback" ? t.rating : null }));
export type NewTicket = z.input<typeof newTicketSchema>;

export const replySchema = z.object({ body: z.string().trim().min(1, "Write a reply").max(5000) });
