/**
 * Business details for an assistant: shown on the About screen of the share-link app and
 * website widget, and given to the assistant so it can answer "where are you?" and
 * "what's your number?" correctly. Pure functions, used on server and client.
 */

export const BUSINESS_FIELDS = ["about", "phone", "email", "website", "address", "maps_url", "hours"] as const;
export type BusinessField = (typeof BUSINESS_FIELDS)[number];
export type BusinessProfile = Record<BusinessField, string>;

export const EMPTY_BUSINESS: BusinessProfile = { about: "", phone: "", email: "", website: "", address: "", maps_url: "", hours: "" };

export const BUSINESS_LIMITS: Record<BusinessField, number> = {
  about: 600,
  phone: 30,
  email: 120,
  website: 200,
  address: 300,
  maps_url: 500,
  hours: 400,
};

/** Reads the stored JSON, keeping only known string fields. Never throws. */
export function parseBusiness(json: string | null | undefined): BusinessProfile {
  let raw: unknown = {};
  try {
    raw = JSON.parse(json || "{}");
  } catch {}
  const out = { ...EMPTY_BUSINESS };
  if (raw && typeof raw === "object")
    for (const f of BUSINESS_FIELDS) {
      const v = (raw as Record<string, unknown>)[f];
      if (typeof v === "string") out[f] = v.trim().slice(0, BUSINESS_LIMITS[f]);
    }
  return out;
}

export const hasBusiness = (p: BusinessProfile) => BUSINESS_FIELDS.some((f) => p[f]);

/** tel: link with only digits and a leading +, or null if there aren't enough digits. */
export function telHref(phone: string): string | null {
  const digits = phone.replace(/[^\d+]/g, "").replace(/(?!^)\+/g, "");
  return digits.replace("+", "").length >= 6 ? `tel:${digits}` : null;
}

export const mailHref = (email: string) => (/^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(email) ? `mailto:${email}` : null);

/** Only http(s) links are ever rendered; a bare domain gets https://. */
export function webHref(url: string): string | null {
  const v = url.trim();
  if (!v) return null;
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(v) ? v : `https://${v}`);
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null;
  } catch {
    return null;
  }
}

/** The agency's map link if given, otherwise a Google Maps search for the address. */
export function directionsHref(p: Pick<BusinessProfile, "maps_url" | "address">): string | null {
  return webHref(p.maps_url) || (p.address ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(p.address)}` : null);
}

/** Display form of a website: no scheme, no trailing slash. */
export const prettyUrl = (href: string) => href.replace(/^https?:\/\//, "").replace(/\/$/, "");

/** Facts for the system prompt; empty string when nothing is filled in. */
export function businessPrompt(p: BusinessProfile, brand: string): string {
  const lines = [
    p.about && `About: ${p.about}`,
    p.phone && `Phone: ${p.phone}`,
    p.email && `Email: ${p.email}`,
    p.website && `Website: ${p.website}`,
    p.address && `Address: ${p.address}`,
    p.hours && `Opening hours: ${p.hours}`,
  ].filter(Boolean);
  if (!lines.length) return "";
  return `<business_details>\nThese are ${brand}'s official contact details. Use them exactly when asked how to reach, find or visit ${brand}, and do not invent other contact details.\n${lines.join("\n")}\n</business_details>`;
}
