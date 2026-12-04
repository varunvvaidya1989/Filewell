import { beforeEach, describe, expect, it, vi } from "vitest";
import { db, type User } from "@/lib/db";
import { makeUser } from "./helpers";

let signedIn: User | null = null;
vi.mock("@/lib/auth", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/auth")>()), currentUser: async () => signedIn }));

const { normalizePhone, formatPhone, profileSchema, missingProfile } = await import("@/lib/profile");
const { getProfile } = await import("@/lib/profile-store");
const { invoiceNotes } = await import("@/lib/billing");
const accountRoute = await import("@/app/api/account/route");
const onboardingRoute = await import("@/app/api/account/onboarding/route");

const user = (id: string) => db().prepare("SELECT * FROM users WHERE id = ?").get(id) as User;
const req = (method: string, body?: unknown) =>
  new Request("http://test.local/api/account", { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
const ctx = { params: Promise.resolve({}) };
const patch = async (body: unknown) => {
  const res = await accountRoute.PATCH(req("PATCH", body), ctx);
  return { status: res.status, body: (await res.json()) as { profile?: Record<string, unknown>; error?: string; field?: string } };
};

const COMPANY = {
  name: "Asha Rao",
  phone: "98765 43210",
  business_type: "company",
  entity_type: "private_limited",
  business_name: "Pixel Tadka",
  billing_name: "Pixel Tadka Private Limited",
  website: "pixeltadka.in",
  gstin: "27abcde1234f1z5",
  team_size: "6–20",
  client_count: "6–20",
  address_line1: "401, Lotus Business Park",
  city: "Pune",
  state: "Maharashtra",
  postal_code: "411045",
};

beforeEach(() => {
  signedIn = null;
});

describe("phone numbers", () => {
  it("reads Indian numbers written any common way", () => {
    for (const n of ["9876543210", "98765 43210", "098765-43210", "+91 98765 43210", "91 9876543210", "0091 98765 43210"]) expect(normalizePhone(n)).toBe("+919876543210");
  });
  it("keeps other countries' numbers and rejects nonsense", () => {
    expect(normalizePhone("+971 50 123 4567")).toBe("+971501234567");
    expect(normalizePhone("")).toBe("");
    for (const n of ["12345", "5876543210", "+91 12345 67890", "call me", "+0 1234 5678"]) expect(normalizePhone(n)).toBeNull();
  });
  it("formats Indian numbers for display", () => {
    expect(formatPhone("+919876543210")).toBe("+91 98765 43210");
    expect(formatPhone("+971501234567")).toBe("+971501234567");
  });
});

describe("profile rules", () => {
  const parse = (p: Record<string, unknown>) => profileSchema.safeParse({ name: "A", ...p });
  const issue = (p: Record<string, unknown>) => {
    const r = parse(p);
    return r.success ? null : { field: r.error.issues[0].path.join("."), message: r.error.issues[0].message };
  };

  it("cleans up a valid company profile", () => {
    const r = profileSchema.parse(COMPANY);
    expect(r).toMatchObject({ phone: "+919876543210", website: "https://pixeltadka.in", gstin: "27ABCDE1234F1Z5", country: "India" });
  });
  it("needs a name for agencies and companies, and a company type for companies", () => {
    expect(issue({ business_type: "agency" })?.field).toBe("business_name");
    expect(issue({ business_type: "company", business_name: "X" })?.field).toBe("entity_type");
    expect(issue({ business_type: "freelancer" })).toBeNull();
  });
  it("drops the company type when the business isn't a company", () => {
    expect(profileSchema.parse({ name: "A", business_type: "agency", business_name: "X", entity_type: "llp" }).entity_type).toBe("");
  });
  it("checks the GSTIN against the address state", () => {
    expect(issue({ ...COMPANY, state: "Karnataka" })).toEqual({
      field: "gstin",
      message: "This GSTIN is registered in Maharashtra, but the address is in Karnataka. Use the address the GSTIN is registered at.",
    });
    expect(issue({ ...COMPANY, gstin: "27ABCDE1234F1Z" })?.field).toBe("gstin");
    expect(issue({ ...COMPANY, country: "Singapore", state: "", postal_code: "018989" })?.message).toBe("A GSTIN is only for businesses registered in India");
  });
  it("wants a whole address or none", () => {
    expect(issue({ city: "Pune" })?.field).toBe("address_line1");
    expect(issue({ address_line1: "1 MG Road", city: "Pune", postal_code: "411001" })?.field).toBe("state");
    expect(issue({ address_line1: "1 MG Road", city: "Pune", state: "Maharashtra", postal_code: "41100" })?.field).toBe("postal_code");
    expect(issue({ address_line1: "1 Raffles Pl", city: "Singapore", country: "Singapore", postal_code: "048616" })).toBeNull();
    expect(issue({ state: "Atlantis" })?.field).toBe("state");
  });
  it("rejects choices that aren't on the lists", () => {
    expect(issue({ business_type: "conglomerate" })?.field).toBe("business_type");
    expect(issue({ team_size: "a million" })?.field).toBe("team_size");
  });
  it("lists what an owner still needs to add", () => {
    expect(missingProfile({ phone: "", business_type: "", business_name: "", address_line1: "", city: "", postal_code: "" })).toEqual(["mobile number", "business type", "address"]);
    expect(missingProfile({ phone: "+919876543210", business_type: "agency", business_name: "", address_line1: "x", city: "y", postal_code: "411001" })).toEqual(["business name"]);
    expect(missingProfile(profileSchema.parse(COMPANY))).toEqual([]);
  });
});

describe("/api/account", () => {
  it("needs a signed-in user", async () => {
    expect((await accountRoute.GET(req("GET"), ctx)).status).toBe(401);
    expect((await patch({ name: "x" })).status).toBe(401);
  });

  it("saves an owner's full profile, including the legal name and GSTIN on the user", async () => {
    signedIn = makeUser();
    const { status, body } = await patch(COMPANY);
    expect(status).toBe(200);
    expect(body.profile).toMatchObject({ phone: "+919876543210", business_name: "Pixel Tadka", state: "Maharashtra" });
    const u = user(signedIn.id);
    expect(u).toMatchObject({ name: "Asha Rao", billing_name: "Pixel Tadka Private Limited", gstin: "27ABCDE1234F1Z5" });
    expect(getProfile(u)).toMatchObject({ website: "https://pixeltadka.in", entity_type: "private_limited", onboarded_at: null });
  });

  it("merges partial updates over what's saved", async () => {
    signedIn = makeUser();
    await patch(COMPANY);
    signedIn = user(signedIn.id);
    const { status } = await patch({ job_title: "Founder" });
    expect(status).toBe(200);
    expect(getProfile(user(signedIn.id))).toMatchObject({ job_title: "Founder", business_name: "Pixel Tadka", city: "Pune" });
  });

  it("names the invalid field and saves nothing", async () => {
    signedIn = makeUser();
    const { status, body } = await patch({ ...COMPANY, phone: "12345" });
    expect(status).toBe(400);
    expect(body.field).toBe("phone");
    expect(db().prepare("SELECT COUNT(*) n FROM user_profiles WHERE user_id = ?").get(signedIn.id)).toEqual({ n: 0 });
  });

  it("lets a client login change only their own contact details", async () => {
    const c = makeUser();
    db().prepare("UPDATE users SET account_type = 'client' WHERE id = ?").run(c.id);
    signedIn = user(c.id);
    const { status } = await patch({ name: "Ravi", phone: "9123456780", business_type: "company", gstin: "27ABCDE1234F1Z5", billing_name: "Hijack Ltd" });
    expect(status).toBe(200);
    const after = user(c.id);
    expect(after).toMatchObject({ name: "Ravi", gstin: null, billing_name: null });
    expect(getProfile(after)).toMatchObject({ phone: "+919123456780", business_type: "" });
  });

  it("puts the billing address on Razorpay invoices", async () => {
    signedIn = makeUser();
    await patch(COMPANY);
    expect(invoiceNotes(user(signedIn.id), "growth", "monthly")).toMatchObject({
      billing_name: "Pixel Tadka Private Limited",
      gstin: "27ABCDE1234F1Z5",
      phone: "+919876543210",
      address: "401, Lotus Business Park, Pune, Maharashtra 411045, India",
      state: "Maharashtra",
    });
  });
});

describe("welcome step", () => {
  const post = async (body: unknown) => (await onboardingRoute.POST(req("POST", body), ctx)).status;

  it("saves the basics and marks onboarding done", async () => {
    signedIn = makeUser();
    expect(await post({ profile: { name: "Asha", phone: "9876543210", business_type: "freelancer", referral_source: "Instagram" } })).toBe(200);
    const p = getProfile(user(signedIn.id));
    expect(p.onboarded_at).toEqual(expect.any(Number));
    expect(p).toMatchObject({ phone: "+919876543210", business_type: "freelancer", referral_source: "Instagram" });
  });

  it("skipping marks it done without saving anything, and keeps the first time", async () => {
    signedIn = makeUser();
    expect(await post({ skip: true })).toBe(200);
    const first = getProfile(user(signedIn.id)).onboarded_at;
    expect(first).toEqual(expect.any(Number));
    expect(await post({ profile: { name: "Asha", phone: "9876543210" } })).toBe(200);
    expect(getProfile(user(signedIn.id)).onboarded_at).toBe(first);
  });

  it("stays open when the details are invalid", async () => {
    signedIn = makeUser();
    expect(await post({ profile: { name: "Asha", phone: "nope" } })).toBe(400);
    expect(getProfile(user(signedIn.id)).onboarded_at).toBeNull();
  });

  it("is only for agency owners", async () => {
    const c = makeUser();
    db().prepare("UPDATE users SET account_type = 'client' WHERE id = ?").run(c.id);
    signedIn = user(c.id);
    expect(await post({ skip: true })).toBe(403);
  });
});
