import { z } from "zod";

/**
 * The person and business behind a HelpHai account: contact details, what kind of business it is,
 * and the address used for GST invoices. Shared by the account page (browser) and the API (server),
 * so both apply the same rules. Storage is in profile-store.ts.
 */

export const BUSINESS_TYPES = {
  freelancer: { label: "Freelancer", hint: "Working on your own, not a registered company" },
  agency: { label: "Agency", hint: "A team or studio, registered or not" },
  company: { label: "Registered company", hint: "Pvt Ltd, LLP, OPC, partnership or proprietorship" },
} as const;
export type BusinessType = keyof typeof BUSINESS_TYPES;

export const ENTITY_TYPES = {
  private_limited: "Private limited company",
  llp: "LLP",
  opc: "One person company (OPC)",
  partnership: "Partnership firm",
  proprietorship: "Sole proprietorship",
  public_limited: "Public limited company",
  other: "Other",
} as const;

export const TEAM_SIZES = ["Just me", "2–5", "6–20", "21–50", "51–200", "200+"] as const;
export const CLIENT_COUNTS = ["Just my own business", "1–5", "6–20", "21–50", "50+"] as const;
export const REFERRAL_SOURCES = ["Google search", "Instagram", "LinkedIn", "YouTube", "WhatsApp", "A friend or colleague", "Another agency", "Other"] as const;

/** Indian states and union territories with their GST state codes (the first two digits of a GSTIN). */
export const INDIAN_STATES: Record<string, string> = {
  "Andaman and Nicobar Islands": "35",
  "Andhra Pradesh": "37",
  "Arunachal Pradesh": "12",
  Assam: "18",
  Bihar: "10",
  Chandigarh: "04",
  Chhattisgarh: "22",
  "Dadra and Nagar Haveli and Daman and Diu": "26",
  Delhi: "07",
  Goa: "30",
  Gujarat: "24",
  Haryana: "06",
  "Himachal Pradesh": "02",
  "Jammu and Kashmir": "01",
  Jharkhand: "20",
  Karnataka: "29",
  Kerala: "32",
  Ladakh: "38",
  Lakshadweep: "31",
  "Madhya Pradesh": "23",
  Maharashtra: "27",
  Manipur: "14",
  Meghalaya: "17",
  Mizoram: "15",
  Nagaland: "13",
  Odisha: "21",
  Puducherry: "34",
  Punjab: "03",
  Rajasthan: "08",
  Sikkim: "11",
  "Tamil Nadu": "33",
  Telangana: "36",
  Tripura: "16",
  "Uttar Pradesh": "09",
  Uttarakhand: "05",
  "West Bengal": "19",
};
const STATE_BY_CODE = Object.fromEntries(Object.entries(INDIAN_STATES).map(([name, code]) => [code, name]));

export const GSTIN_RE = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

const isIndia = (country: string) => /^(india|in|bharat)$/i.test(country.trim());

/**
 * Normalises a phone number to international form (+919876543210). Numbers without a country code
 * are taken as Indian: "98765 43210", "098765 43210" and "91 98765 43210" all become +919876543210.
 * Returns null if it can't be a real number.
 */
export function normalizePhone(input: string): string | null {
  const raw = input.trim();
  if (!raw) return "";
  let d = raw.replace(/[\s\-().]/g, "");
  if (d.startsWith("00")) d = `+${d.slice(2)}`;
  if (!d.startsWith("+")) {
    if (/^0[6-9]\d{9}$/.test(d)) d = d.slice(1);
    if (/^[6-9]\d{9}$/.test(d)) d = `+91${d}`;
    else if (/^91[6-9]\d{9}$/.test(d)) d = `+${d}`;
    else return null;
  }
  if (!/^\+[1-9]\d{7,14}$/.test(d)) return null;
  if (d.startsWith("+91") && !/^\+91[6-9]\d{9}$/.test(d)) return null;
  return d;
}

/** "+919876543210" → "+91 98765 43210" for display. */
export function formatPhone(e164: string): string {
  const m = /^\+91(\d{5})(\d{5})$/.exec(e164);
  return m ? `+91 ${m[1]} ${m[2]}` : e164;
}

const text = (max: number) => z.string().trim().max(max).default("");
const oneOf = <T extends readonly string[]>(values: T) => z.union([z.literal(""), z.enum(values as unknown as [string, ...string[]])]).default("");

/** Everything the account page can send. Fields a client login can't change are dropped by the API. */
export const profileSchema = z
  .object({
    name: z.string().trim().min(1, "Enter your name").max(100),
    phone: text(30),
    job_title: text(80),
    whatsapp_updates: z.boolean().default(false),
    business_type: oneOf(Object.keys(BUSINESS_TYPES) as BusinessType[]),
    entity_type: oneOf(Object.keys(ENTITY_TYPES) as (keyof typeof ENTITY_TYPES)[]),
    business_name: text(120),
    billing_name: text(120),
    website: text(200),
    gstin: z.string().trim().toUpperCase().max(15).default(""),
    team_size: oneOf(TEAM_SIZES),
    client_count: oneOf(CLIENT_COUNTS),
    address_line1: text(150),
    address_line2: text(150),
    city: text(80),
    state: text(80),
    postal_code: text(12),
    country: z.string().trim().max(60).default("India"),
    referral_source: oneOf(REFERRAL_SOURCES),
  })
  .transform((p, ctx) => {
    const fail = (path: string, message: string) => {
      ctx.addIssue({ code: "custom", path: [path], message });
      return z.NEVER;
    };
    const phone = normalizePhone(p.phone);
    if (phone === null) return fail("phone", "Enter a valid mobile number, e.g. 98765 43210 or +971 50 123 4567");

    let website = p.website;
    if (website) {
      if (!/^https?:\/\//i.test(website)) website = `https://${website}`;
      try {
        const u = new URL(website);
        if (!u.hostname.includes(".")) throw new Error();
        website = u.toString().replace(/\/$/, "");
      } catch {
        return fail("website", "Enter a website address like yourstudio.in");
      }
    }

    const country = p.country || "India";
    const india = isIndia(country);
    if (india && p.state && !INDIAN_STATES[p.state]) return fail("state", "Choose a state from the list");
    const hasAddress = [p.address_line1, p.address_line2, p.city, p.postal_code].some(Boolean);
    if (hasAddress) {
      if (!p.address_line1) return fail("address_line1", "Add the street address, or leave the address empty");
      if (!p.city) return fail("city", "Add the city");
      if (india && !p.state) return fail("state", "Choose the state");
      if (india ? !/^[1-9]\d{5}$/.test(p.postal_code) : !/^[A-Za-z0-9 -]{3,10}$/.test(p.postal_code))
        return fail("postal_code", india ? "Enter the 6-digit PIN code" : "Enter the postal code");
    }

    if (p.gstin) {
      if (!GSTIN_RE.test(p.gstin)) return fail("gstin", "Enter a valid 15-character GSTIN, e.g. 27ABCDE1234F1Z5");
      if (!india) return fail("gstin", "A GSTIN is only for businesses registered in India");
      const gstState = STATE_BY_CODE[p.gstin.slice(0, 2)];
      if (p.state && gstState && gstState !== p.state)
        return fail("gstin", `This GSTIN is registered in ${gstState}, but the address is in ${p.state}. Use the address the GSTIN is registered at.`);
    }

    if ((p.business_type === "agency" || p.business_type === "company") && !p.business_name)
      return fail("business_name", p.business_type === "company" ? "Enter the company name" : "Enter the agency name");
    if (p.business_type === "company" && !p.entity_type) return fail("entity_type", "Choose the type of company");

    return {
      ...p,
      phone,
      website,
      country: india ? "India" : country,
      entity_type: p.business_type === "company" ? p.entity_type : "",
    };
  });
export type ProfileInput = z.input<typeof profileSchema>;
export type ProfileData = z.output<typeof profileSchema>;

/** Fields a client login (invited by an agency) may change: only their own contact details. */
export const CLIENT_FIELDS = ["name", "phone", "job_title", "whatsapp_updates"] as const;

/** What an agency owner still hasn't told us, in the order they're asked for. Empty when complete. */
export function missingProfile(p: Pick<ProfileData, "phone" | "business_type" | "business_name" | "address_line1" | "city" | "postal_code">): string[] {
  const missing: string[] = [];
  if (!p.phone) missing.push("mobile number");
  if (!p.business_type) missing.push("business type");
  else if (p.business_type !== "freelancer" && !p.business_name) missing.push("business name");
  if (!p.address_line1 || !p.city || !p.postal_code) missing.push("address");
  return missing;
}
