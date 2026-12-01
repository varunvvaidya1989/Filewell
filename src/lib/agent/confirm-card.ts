/**
 * Builds the confirmation card a customer approves before a write runs. The card is generated in code
 * from the tool's input schema and the exact input that will run, never written by the model, so an
 * injected instruction can change what the assistant says but not what the customer approves.
 *
 * Schema hints (zod `.meta({...})`): title, format ("date-time" | "date"), x-filewell-order,
 * x-filewell-hidden, x-filewell-unit ("INR" | "paise"), x-filewell-format ("phone"), x-enumLabels.
 */
import { z } from "zod";
import { formatINR } from "@/lib/plans";
import { t, type Locale } from "@/lib/i18n/widget";
import type { ConfirmCard, Prepared, ToolMeta } from "./types";

type Prop = {
  type?: string | string[];
  title?: string;
  format?: string;
  enum?: unknown[];
  properties?: Record<string, Prop>;
  items?: Prop;
  "x-filewell-order"?: number;
  "x-filewell-hidden"?: boolean;
  "x-filewell-unit"?: "INR" | "paise";
  "x-filewell-format"?: "phone";
  "x-enumLabels"?: Record<string, string>;
};

export const MAX_FIELDS = 8;
const MAX_VALUE = 80;
const SKIP_KEYS = /^(idempotency[_-]?key|request[_-]?id|ref)$/i;

export const humanize = (key: string) => {
  const s = key.replace(/[_-]+/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2").trim().toLowerCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
};

const clip = (s: string, n = MAX_VALUE) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** 919876543210 → "+91 98765 •••10". Shows enough for the customer to recognise their number. */
export function maskPhone(raw: string): string {
  const d = raw.replace(/\D/g, "");
  if (d.length < 6) return raw;
  const cc = d.length > 10 ? `+${d.slice(0, d.length - 10)} ` : "";
  const local = d.slice(-10);
  return `${cc}${local.slice(0, 5)} •••${local.slice(-2)}`;
}

function formatValue(v: unknown, p: Prop, locale: Locale, timeZone: string): string {
  if (v === null || v === undefined || v === "") return "";
  if (p["x-filewell-format"] === "phone") return maskPhone(String(v));
  if (p["x-filewell-unit"] === "INR" && typeof v === "number") return formatINR(v);
  if (p["x-filewell-unit"] === "paise" && typeof v === "number") return formatINR(v / 100);
  if (p.enum && p["x-enumLabels"]?.[String(v)]) return p["x-enumLabels"][String(v)];
  if ((p.format === "date-time" || p.format === "date") && typeof v === "string") {
    const d = new Date(v);
    if (!Number.isNaN(d.getTime())) {
      const opts: Intl.DateTimeFormatOptions =
        p.format === "date"
          ? { weekday: "short", day: "numeric", month: "short", timeZone }
          : { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone };
      return new Intl.DateTimeFormat(locale === "en" ? "en-IN" : `${locale}-IN`, opts).format(d);
    }
  }
  if (typeof v === "boolean") return v ? "Yes" : "No";
  if (Array.isArray(v)) {
    if (!v.length) return "";
    const first = formatValue(v[0], p.items || {}, locale, timeZone);
    return v.length === 1 ? first : clip(`${v.length} items: ${first}`);
  }
  if (typeof v === "object") return "";
  return clip(String(v));
}

/** Card fields from the schema, in order: x-filewell-order, then required, then schema order. */
export function cardFields(
  schema: z.ZodObject,
  input: Record<string, unknown>,
  locale: Locale,
  timeZone: string,
): { label: string; value: string }[] {
  const json = z.toJSONSchema(schema, { io: "input", unrepresentable: "any" }) as { properties?: Record<string, Prop>; required?: string[] };
  const props = json.properties || {};
  const required = json.required || [];
  const keys = Object.keys(props).sort((a, b) => {
    const oa = props[a]["x-filewell-order"] ?? Infinity;
    const ob = props[b]["x-filewell-order"] ?? Infinity;
    if (oa !== ob) return oa - ob;
    const ra = required.indexOf(a) >= 0 ? 0 : 1;
    const rb = required.indexOf(b) >= 0 ? 0 : 1;
    return ra - rb;
  });
  const out: { label: string; value: string }[] = [];
  for (const key of keys) {
    const p = props[key];
    if (p["x-filewell-hidden"] || SKIP_KEYS.test(key)) continue;
    const v = input[key];
    // One level of nesting: Parent · child.
    if (v && typeof v === "object" && !Array.isArray(v) && p.properties) {
      for (const [ck, cp] of Object.entries(p.properties)) {
        if (cp["x-filewell-hidden"]) continue;
        const value = formatValue((v as Record<string, unknown>)[ck], cp, locale, timeZone);
        if (value) out.push({ label: `${p.title || humanize(key)} · ${cp.title || humanize(ck)}`, value });
      }
      continue;
    }
    const value = formatValue(v, p, locale, timeZone);
    if (value) out.push({ label: p.title || humanize(key), value });
  }
  if (out.length > MAX_FIELDS) {
    const more = out.length - (MAX_FIELDS - 1);
    return [...out.slice(0, MAX_FIELDS - 1), { label: "", value: `and ${more} more details` }];
  }
  return out;
}

export function buildCard(opts: {
  id: string;
  meta: ToolMeta;
  input: Record<string, unknown>;
  prepared?: Prepared;
  locale: Locale;
  timeZone: string;
  expiresAt: number;
}): ConfirmCard {
  const own = opts.prepared?.card;
  return {
    id: opts.id,
    title: clip(own?.title || opts.meta.title, 120),
    fields: own?.fields?.length ? own.fields.slice(0, MAX_FIELDS) : cardFields(opts.meta.input, opts.input, opts.locale, opts.timeZone),
    note: own?.note ? clip(own.note, 300) : undefined,
    expiresAt: opts.expiresAt,
    actions: [
      { id: "yes", label: t(opts.locale, "confirmYes") },
      { id: "no", label: t(opts.locale, "confirmNo") },
    ],
  };
}

/** Plain-text card for WhatsApp (body ≤ 1,024 characters) and for old widgets that can't show cards. */
export function cardText(card: ConfirmCard): string {
  const lines = [`*${card.title}*`, ...card.fields.map((f) => (f.label ? `${f.label}: ${f.value}` : f.value))];
  if (card.note) lines.push("", card.note);
  const text = lines.join("\n");
  return text.length > 1024 ? `${text.slice(0, 1023)}…` : text;
}
