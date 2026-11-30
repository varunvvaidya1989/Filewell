import { z } from "zod";
import { route, json, authedOwner } from "@/lib/api";
import { GSTIN_RE } from "@/lib/billing";
import { db } from "@/lib/db";

const schema = z.object({
  billing_name: z.string().trim().max(120),
  gstin: z
    .string()
    .trim()
    .toUpperCase()
    .refine((v) => v === "" || GSTIN_RE.test(v), "Enter a valid 15-character GSTIN, e.g. 27ABCDE1234F1Z5"),
});

// Business name + GSTIN, passed to Razorpay with new subscriptions for GST invoices.
export const PATCH = route(async (req) => {
  const user = await authedOwner();
  const body = schema.parse(await req.json());
  db().prepare("UPDATE users SET billing_name = ?, gstin = ? WHERE id = ?").run(body.billing_name || null, body.gstin || null, user.id);
  return json({ ok: true });
});
