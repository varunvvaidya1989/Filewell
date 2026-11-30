import { z } from "zod";
import { route, json, authed } from "@/lib/api";
import { requireAssistantApi } from "@/lib/access";
import { db } from "@/lib/db";
import { BUSINESS_LIMITS, mailHref, telHref, webHref } from "@/lib/business";

const text = (max: number) => z.string().trim().max(max).default("");

const schema = z.object({
  about: text(BUSINESS_LIMITS.about),
  phone: text(BUSINESS_LIMITS.phone).refine((v) => !v || telHref(v), "Enter a phone number with its country code, e.g. +91 98765 43210"),
  email: text(BUSINESS_LIMITS.email).refine((v) => !v || mailHref(v), "Enter a valid email address"),
  website: text(BUSINESS_LIMITS.website).refine((v) => !v || webHref(v), "Enter a website address, e.g. bloomdental.in"),
  address: text(BUSINESS_LIMITS.address),
  maps_url: text(BUSINESS_LIMITS.maps_url).refine((v) => !v || webHref(v), "Paste a Google Maps link (or leave it empty)"),
  hours: text(BUSINESS_LIMITS.hours),
});

/**
 * Business details shown on the app's About screen and used by the assistant.
 * Clients with knowledge access can keep them up to date, like the rest of the knowledge.
 */
export const PUT = route<{ id: string }>(async (req, { id }) => {
  const user = await authed();
  requireAssistantApi(user, id, "knowledge");
  const body = schema.parse(await req.json());
  db().prepare("UPDATE assistants SET business_profile = ? WHERE id = ?").run(JSON.stringify(body), id);
  return json({ business: body });
});
