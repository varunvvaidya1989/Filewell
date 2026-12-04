"use client";
import { useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Briefcase, Building2, Check, Info, User as UserIcon } from "lucide-react";
import { api } from "@/lib/client";
import {
  BUSINESS_TYPES,
  CLIENT_COUNTS,
  ENTITY_TYPES,
  INDIAN_STATES,
  REFERRAL_SOURCES,
  TEAM_SIZES,
  formatPhone,
  type BusinessType,
} from "@/lib/profile";
import { Button, Card, Input, cx } from "./ui";

export type ProfileValues = {
  name: string;
  email: string;
  phone: string;
  job_title: string;
  whatsapp_updates: boolean;
  business_type: string;
  entity_type: string;
  business_name: string;
  billing_name: string;
  website: string;
  gstin: string;
  team_size: string;
  client_count: string;
  address_line1: string;
  address_line2: string;
  city: string;
  state: string;
  postal_code: string;
  country: string;
  referral_source: string;
};

const TYPE_ICONS: Record<BusinessType, typeof UserIcon> = { freelancer: UserIcon, agency: Briefcase, company: Building2 };
const COUNTRIES = ["India", "United Arab Emirates", "Singapore", "United Kingdom", "United States", "Australia", "Canada", "Nepal", "Sri Lanka", "Bangladesh"];
const selectCls = "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 min-h-11 sm:min-h-9 text-base sm:text-sm text-slate-900 shadow-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-100";

/**
 * A labelled form control. Its three parts (label, control, hint) are rows of the parent grid
 * (subgrid), so controls side by side line up even when one label or hint wraps onto two lines.
 */
/** An ⓘ that explains a field on hover or keyboard focus (and tap on phones, which focuses it). */
function InfoTip({ text }: { text: string }) {
  return (
    <span
      tabIndex={0}
      role="img"
      aria-label={text}
      // Inside a <label>: stop a click on the icon from opening the field's control.
      onClick={(e) => e.preventDefault()}
      className="group relative inline-flex items-center text-slate-400 hover:text-slate-600 focus-visible:text-slate-600 cursor-help outline-none"
    >
      <Info size={14} aria-hidden />
      <span
        role="tooltip"
        className="pointer-events-none absolute bottom-full left-1/2 z-20 mb-2 w-56 -translate-x-1/2 rounded-lg bg-slate-900 px-2.5 py-1.5 text-xs font-normal leading-snug text-white opacity-0 shadow-lg transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100 group-focus:opacity-100"
      >
        {text}
      </span>
    </span>
  );
}

function Field(props: { label: string; info?: string; hint?: ReactNode; error?: string; optional?: boolean; className?: string; children: ReactNode }) {
  return (
    <label className={cx("grid grid-rows-subgrid row-span-3 gap-y-1.5 content-start min-w-0", props.className)}>
      <span className="flex items-end justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-800">
          {props.label}
          {props.info && <InfoTip text={props.info} />}
        </span>
        {props.optional && <span className="text-xs text-slate-400 shrink-0">Optional</span>}
      </span>
      <span className="block">{props.children}</span>
      {props.error ? (
        <span className="block text-xs text-red-600" role="alert">
          {props.error}
        </span>
      ) : (
        <span className="block text-xs text-slate-500 empty:hidden">{props.hint}</span>
      )}
    </label>
  );
}

function Section(props: { title: string; description: string; children: ReactNode }) {
  return (
    <Card className="p-5 sm:p-6 grid lg:grid-cols-[220px_1fr] gap-x-8 gap-y-4">
      <div>
        <h2 className="font-semibold">{props.title}</h2>
        <p className="text-sm text-slate-500 mt-1">{props.description}</p>
      </div>
      <div className="space-y-4 min-w-0">{props.children}</div>
    </Card>
  );
}

/**
 * The account profile form. `account` is the full page; `welcome` is the short first-run step
 * (contact details and business basics, with "Skip for now"). Client logins only see "You".
 */
export function ProfileForm({ initial, mode, isClient = false }: { initial: ProfileValues; mode: "account" | "welcome"; isClient?: boolean }) {
  const router = useRouter();
  const [f, setF] = useState({ ...initial, phone: initial.phone ? formatPhone(initial.phone) : "" });
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<{ field?: string; message: string } | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const set = <K extends keyof ProfileValues>(k: K, v: ProfileValues[K]) => {
    setF((s) => ({ ...s, [k]: v }));
    setSaved(false);
    if (error?.field === k) setError(null);
  };
  const err = (k: keyof ProfileValues) => (error?.field === k ? error.message : undefined);
  const india = /^(india|in|bharat)$/i.test(f.country.trim() || "India");
  const type = f.business_type as BusinessType | "";
  const welcome = mode === "welcome";

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const { email: _email, ...fields } = f;
    try {
      if (welcome) {
        await api("/api/account/onboarding", { method: "POST", json: { profile: fields } });
        router.push("/app");
        router.refresh();
        return;
      }
      const { profile } = await api<{ profile: ProfileValues }>("/api/account", { method: "PATCH", json: isClient ? { name: f.name, phone: f.phone, job_title: f.job_title, whatsapp_updates: f.whatsapp_updates } : fields });
      setF((s) => ({ ...s, ...profile, phone: profile.phone ? formatPhone(profile.phone) : "" }));
      setSaved(true);
      router.refresh();
    } catch (e2) {
      const field = (e2 as Error & { field?: string }).field;
      setError({ field, message: (e2 as Error).message });
      requestAnimationFrame(() => {
        const el = field ? formRef.current?.querySelector<HTMLElement>(`[name="${field}"]`) : null;
        el?.focus();
        el?.scrollIntoView({ block: "center", behavior: "smooth" });
      });
    }
    setBusy(false);
  }

  async function skip() {
    setBusy(true);
    await api("/api/account/onboarding", { method: "POST", json: { skip: true } }).catch(() => {});
    router.push("/app");
    router.refresh();
  }

  const nameField = (
    <Field label="Full name" error={err("name")}>
      <Input name="name" value={f.name} onChange={(e) => set("name", e.target.value)} autoComplete="name" maxLength={100} required />
    </Field>
  );
  const phoneField = (
    <Field label="Mobile number" hint="Indian numbers can skip +91. We call only about your account." error={err("phone")}>
      <Input name="phone" type="tel" inputMode="tel" value={f.phone} onChange={(e) => set("phone", e.target.value)} autoComplete="tel" placeholder="98765 43210" maxLength={30} />
    </Field>
  );
  const whatsapp = (
    <label className="flex items-start gap-2.5 text-sm">
      <input type="checkbox" checked={f.whatsapp_updates} onChange={(e) => set("whatsapp_updates", e.target.checked)} className="mt-0.5 h-4 w-4 accent-brand-600" />
      <span>
        Send me product updates and tips on WhatsApp
        <span className="block text-xs text-slate-500">Occasional, and you can turn it off here any time.</span>
      </span>
    </label>
  );

  const typeTiles = (
    <div>
      <span className="block text-sm font-medium text-slate-800 mb-1.5">What best describes you?</span>
      <div role="radiogroup" aria-label="Business type" className="grid sm:grid-cols-3 gap-2">
        {(Object.keys(BUSINESS_TYPES) as BusinessType[]).map((t) => {
          const Icon = TYPE_ICONS[t];
          const active = type === t;
          return (
            <button
              key={t}
              type="button"
              role="radio"
              aria-checked={active}
              name={t === "freelancer" ? "business_type" : undefined}
              onClick={() => set("business_type", t)}
              className={cx(
                "flex flex-col items-start justify-start h-full text-left rounded-xl border p-3 transition-colors duration-200",
                active ? "border-brand-500 bg-brand-50 ring-1 ring-brand-500" : "border-slate-200 hover:border-slate-300",
              )}
            >
              <Icon size={18} className={active ? "text-brand-600" : "text-slate-400"} aria-hidden />
              <span className="block text-sm font-medium mt-1.5">{BUSINESS_TYPES[t].label}</span>
              <span className="block text-xs text-slate-500 mt-0.5">{BUSINESS_TYPES[t].hint}</span>
            </button>
          );
        })}
      </div>
      {err("business_type") && <p className="text-xs text-red-600 mt-1">{err("business_type")}</p>}
    </div>
  );

  const businessName = (
    <Field
      label={type === "company" ? "Company name" : type === "agency" ? "Agency name" : "Business or brand name"}
      optional={type !== "agency" && type !== "company"}
      hint="The name your clients know you by."
      error={err("business_name")}
    >
      <Input name="business_name" value={f.business_name} onChange={(e) => set("business_name", e.target.value)} autoComplete="organization" maxLength={120} />
    </Field>
  );

  const sizeFields = (
    <div className="grid sm:grid-cols-2 gap-4">
      <Field label="Team size" optional>
        <select name="team_size" value={f.team_size} onChange={(e) => set("team_size", e.target.value)} className={selectCls}>
          <option value="">Choose…</option>
          {TEAM_SIZES.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </Field>
      <Field label="Client size" info="How many clients you expect to set up AI assistants for. Choose “Just my own business” if it's only for you." optional>
        <select name="client_count" value={f.client_count} onChange={(e) => set("client_count", e.target.value)} className={selectCls}>
          <option value="">Choose…</option>
          {CLIENT_COUNTS.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </Field>
    </div>
  );

  const actions = (
    <div className={cx("flex items-center gap-3 flex-wrap", !welcome && "sticky bottom-3 rounded-xl border border-slate-200 bg-white/90 backdrop-blur px-4 py-3 shadow-sm")}>
      <Button type="submit" disabled={busy}>
        {busy ? "Saving…" : welcome ? "Continue" : "Save changes"}
      </Button>
      {welcome && (
        <Button type="button" variant="ghost" onClick={skip} disabled={busy}>
          Skip for now
        </Button>
      )}
      {saved && (
        <span className="text-sm text-emerald-700 inline-flex items-center gap-1">
          <Check size={15} /> Saved
        </span>
      )}
      {error && !error.field && <span className="text-sm text-red-600">{error.message}</span>}
      {error?.field && <span className="text-sm text-red-600">Check the highlighted field.</span>}
    </div>
  );

  if (welcome) {
    return (
      <form ref={formRef} onSubmit={submit} className="space-y-5" noValidate>
        <div className="grid sm:grid-cols-2 gap-4">
          {nameField}
          {phoneField}
        </div>
        {typeTiles}
        {type && businessName}
        {sizeFields}
        <Field label="How did you hear about HelpHai?" optional>
          <select name="referral_source" value={f.referral_source} onChange={(e) => set("referral_source", e.target.value)} className={selectCls}>
            <option value="">Choose…</option>
            {REFERRAL_SOURCES.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </Field>
        {whatsapp}
        {actions}
      </form>
    );
  }

  return (
    <form ref={formRef} onSubmit={submit} className="space-y-5" noValidate>
      <Section title="You" description={isClient ? "Your contact details, visible to the agency that invited you." : "Who we contact about your account."}>
        <div className="grid sm:grid-cols-2 gap-4">
          {nameField}
          <Field label="Email" hint="You sign in with this. To change it, contact support.">
            <Input value={f.email} readOnly aria-readonly className="bg-slate-100! text-slate-500! shadow-none! cursor-default" />
          </Field>
          {phoneField}
          <Field label="Job title" optional error={err("job_title")}>
            <Input name="job_title" value={f.job_title} onChange={(e) => set("job_title", e.target.value)} autoComplete="organization-title" placeholder="Founder" maxLength={80} />
          </Field>
        </div>
        {whatsapp}
      </Section>

      {!isClient && (
        <>
          <Section title="Business" description="Helps us tailor HelpHai to how you work. Freelancers can leave the business fields empty.">
            {typeTiles}
            {type === "company" && (
              <Field label="Type of company" error={err("entity_type")}>
                <select name="entity_type" value={f.entity_type} onChange={(e) => set("entity_type", e.target.value)} className={selectCls}>
                  <option value="">Choose…</option>
                  {Object.entries(ENTITY_TYPES).map(([v, label]) => (
                    <option key={v} value={v}>
                      {label}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            <div className="grid sm:grid-cols-2 gap-4">
              {businessName}
              <Field label="Website" optional error={err("website")}>
                <Input name="website" value={f.website} onChange={(e) => set("website", e.target.value)} autoComplete="url" placeholder="yourstudio.in" maxLength={200} />
              </Field>
            </div>
            {sizeFields}
          </Section>

          <Section title="Invoice details" description="Printed on your GST invoices. The address's state is the place of supply, so it must match your GSTIN.">
            <div className="grid sm:grid-cols-2 gap-4">
              <Field label="Legal name on invoices" optional hint="As registered for GST. Leave empty to use the business name." error={err("billing_name")}>
                <Input name="billing_name" value={f.billing_name} onChange={(e) => set("billing_name", e.target.value)} placeholder={f.business_name || f.name} maxLength={120} />
              </Field>
              <Field label="GSTIN" optional hint="To claim input tax credit." error={err("gstin")}>
                <Input
                  name="gstin"
                  value={f.gstin}
                  onChange={(e) => set("gstin", e.target.value.toUpperCase())}
                  placeholder="27ABCDE1234F1Z5"
                  maxLength={15}
                  className="font-mono uppercase"
                />
              </Field>
            </div>
            <Field label="Address" error={err("address_line1")}>
              <Input name="address_line1" value={f.address_line1} onChange={(e) => set("address_line1", e.target.value)} autoComplete="address-line1" placeholder="Building, street" maxLength={150} />
            </Field>
            <Field label="Address line 2" optional error={err("address_line2")}>
              <Input name="address_line2" value={f.address_line2} onChange={(e) => set("address_line2", e.target.value)} autoComplete="address-line2" placeholder="Area, landmark" maxLength={150} />
            </Field>
            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <Field label="City" error={err("city")}>
                <Input name="city" value={f.city} onChange={(e) => set("city", e.target.value)} autoComplete="address-level2" maxLength={80} />
              </Field>
              <Field label={india ? "State" : "State / region"} error={err("state")}>
                {india ? (
                  <select name="state" value={f.state} onChange={(e) => set("state", e.target.value)} autoComplete="address-level1" className={selectCls}>
                    <option value="">Choose…</option>
                    {Object.keys(INDIAN_STATES).map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                ) : (
                  <Input name="state" value={f.state} onChange={(e) => set("state", e.target.value)} autoComplete="address-level1" maxLength={80} />
                )}
              </Field>
              <Field label={india ? "PIN code" : "Postal code"} error={err("postal_code")}>
                <Input
                  name="postal_code"
                  value={f.postal_code}
                  onChange={(e) => set("postal_code", e.target.value)}
                  autoComplete="postal-code"
                  inputMode={india ? "numeric" : "text"}
                  maxLength={india ? 6 : 12}
                />
              </Field>
              <Field label="Country" error={err("country")}>
                <Input
                  name="country"
                  list="hh-countries"
                  value={f.country}
                  onChange={(e) => {
                    const next = e.target.value;
                    const wasIndia = india;
                    set("country", next);
                    // The state list only fits India; start the state again when moving in or out.
                    if (wasIndia !== /^(india|in|bharat)$/i.test(next.trim() || "India")) set("state", "");
                  }}
                  autoComplete="country-name"
                  maxLength={60}
                />
                <datalist id="hh-countries">
                  {COUNTRIES.map((c) => (
                    <option key={c} value={c} />
                  ))}
                </datalist>
              </Field>
            </div>
          </Section>
        </>
      )}
      {actions}
    </form>
  );
}
