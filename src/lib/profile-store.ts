import "server-only";
import { db, type User } from "@/lib/db";
import { CLIENT_FIELDS, profileSchema, type ProfileData } from "@/lib/profile";

type Row = Omit<ProfileData, "name" | "billing_name" | "gstin" | "whatsapp_updates"> & {
  user_id: string;
  whatsapp_updates: number;
  onboarded_at: number | null;
  updated_at: number;
};

export type Profile = ProfileData & { email: string; onboarded_at: number | null };

const BLANK = {
  phone: "",
  job_title: "",
  whatsapp_updates: 0,
  business_type: "",
  entity_type: "",
  business_name: "",
  website: "",
  team_size: "",
  client_count: "",
  address_line1: "",
  address_line2: "",
  city: "",
  state: "",
  postal_code: "",
  country: "India",
  referral_source: "",
  onboarded_at: null,
} as const;

/** The account's profile, with the name, legal name and GSTIN that live on users. */
export function getProfile(user: User): Profile {
  const row = (db().prepare("SELECT * FROM user_profiles WHERE user_id = ?").get(user.id) as Row | undefined) ?? BLANK;
  return {
    ...(row as Omit<Row, "user_id" | "updated_at">),
    whatsapp_updates: !!row.whatsapp_updates,
    name: user.name,
    email: user.email,
    billing_name: user.billing_name || "",
    gstin: user.gstin || "",
    onboarded_at: row.onboarded_at,
  } as Profile;
}

/**
 * Applies a change (any subset of fields) over the saved profile, validates the result as a whole and
 * saves it. Client logins can only change their own contact details; other fields are ignored.
 * `finishOnboarding` marks the welcome step done. Throws a ZodError for invalid input.
 */
export function saveProfile(user: User, change: Record<string, unknown>, opts: { finishOnboarding?: boolean } = {}): Profile {
  const current = getProfile(user);
  const allowed = user.account_type === "client" ? Object.fromEntries(CLIENT_FIELDS.filter((k) => k in change).map((k) => [k, change[k]])) : change;
  const { email: _email, onboarded_at: _onboarded, ...base } = current;
  const p = profileSchema.parse({ ...base, ...allowed });
  const now = Date.now();
  const conn = db();
  conn.transaction(() => {
    conn.prepare("UPDATE users SET name = ?, billing_name = ?, gstin = ? WHERE id = ?").run(p.name, p.billing_name || null, p.gstin || null, user.id);
    conn
      .prepare(
        `INSERT INTO user_profiles (user_id, phone, job_title, whatsapp_updates, business_type, entity_type, business_name, website, team_size,
           client_count, address_line1, address_line2, city, state, postal_code, country, referral_source, onboarded_at, updated_at)
         VALUES (@user_id, @phone, @job_title, @whatsapp_updates, @business_type, @entity_type, @business_name, @website, @team_size,
           @client_count, @address_line1, @address_line2, @city, @state, @postal_code, @country, @referral_source, @onboarded_at, @updated_at)
         ON CONFLICT(user_id) DO UPDATE SET phone = excluded.phone, job_title = excluded.job_title, whatsapp_updates = excluded.whatsapp_updates,
           business_type = excluded.business_type, entity_type = excluded.entity_type, business_name = excluded.business_name,
           website = excluded.website, team_size = excluded.team_size, client_count = excluded.client_count,
           address_line1 = excluded.address_line1, address_line2 = excluded.address_line2, city = excluded.city, state = excluded.state,
           postal_code = excluded.postal_code, country = excluded.country, referral_source = excluded.referral_source,
           onboarded_at = COALESCE(user_profiles.onboarded_at, excluded.onboarded_at), updated_at = excluded.updated_at`,
      )
      .run({
        user_id: user.id,
        phone: p.phone,
        job_title: p.job_title,
        whatsapp_updates: p.whatsapp_updates ? 1 : 0,
        business_type: p.business_type,
        entity_type: p.entity_type,
        business_name: p.business_name,
        website: p.website,
        team_size: p.team_size,
        client_count: p.client_count,
        address_line1: p.address_line1,
        address_line2: p.address_line2,
        city: p.city,
        state: p.state,
        postal_code: p.postal_code,
        country: p.country,
        referral_source: p.referral_source,
        onboarded_at: opts.finishOnboarding ? now : null,
        updated_at: now,
      });
  })();
  return { ...p, email: user.email, onboarded_at: current.onboarded_at ?? (opts.finishOnboarding ? now : null) };
}

/** "Skip for now" on the welcome step: don't show it again. */
export function skipOnboarding(userId: string) {
  db()
    .prepare(
      `INSERT INTO user_profiles (user_id, onboarded_at, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET onboarded_at = COALESCE(user_profiles.onboarded_at, excluded.onboarded_at)`,
    )
    .run(userId, Date.now(), Date.now());
}
