import "server-only";
import { guardedFetch, NetError } from "@/lib/net";
import { checkLogo, LogoError, toDataUri } from "@/lib/brand-logo";
import type { FontId, HeaderStyle } from "@/lib/widget-theme";

/**
 * "Match my website": reads a business's home page (and a few of its stylesheets) and suggests a
 * logo, brand and accent colours, a font style and the business name. Nothing is saved here: the
 * owner sees the suggestion in settings and applies what they like.
 */

export type BrandSuggestion = {
  url: string;
  name: string;
  /** The logo as a data URI, ready to preview and save. */
  logo: string | null;
  color: string | null;
  accent: string | null;
  font: FontId;
  /** The font family the site uses, for showing the owner what was matched. */
  fontName: string;
  header: HeaderStyle;
};

export class BrandImportError extends Error {
  name = "BrandImportError";
}

// ---------- Colours ----------

type RGB = [number, number, number];

function parseColor(raw: string): RGB | null {
  const v = raw.trim().toLowerCase();
  let m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/.exec(v);
  if (m) {
    const h = m[1].length === 3 ? m[1].replace(/./g, (c) => c + c) : m[1];
    const n = parseInt(h, 16);
    return [n >> 16, (n >> 8) & 255, n & 255];
  }
  m = /^rgba?\(\s*(\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/.exec(v);
  if (m) {
    if (m[4] !== undefined && parseFloat(m[4]) / (m[4].endsWith("%") ? 100 : 1) < 0.6) return null; // mostly transparent
    const c = [m[1], m[2], m[3]].map(Number) as RGB;
    return c.every((x) => x <= 255) ? c : null;
  }
  m = /^hsla?\(\s*([\d.]+)(?:deg)?[\s,]+([\d.]+)%[\s,]+([\d.]+)%/.exec(v);
  if (m) return hslToRgb(Number(m[1]), Number(m[2]) / 100, Number(m[3]) / 100);
  return null;
}

function hslToRgb(h: number, s: number, l: number): RGB {
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [f(0), f(8), f(4)].map((x) => Math.round(x * 255)) as RGB;
}

function hsl([r, g, b]: RGB): { h: number; s: number; l: number } {
  const [R, G, B] = [r / 255, g / 255, b / 255];
  const max = Math.max(R, G, B);
  const min = Math.min(R, G, B);
  const l = (max + min) / 2;
  const d = max - min;
  if (!d) return { h: 0, s: 0, l };
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = max === R ? ((G - B) / d) % 6 : max === G ? (B - R) / d + 2 : (R - G) / d + 4;
  return { h: (h * 60 + 360) % 360, s, l };
}

const toHex = (c: RGB) => `#${c.map((x) => x.toString(16).padStart(2, "0")).join("")}`;
const distance = (a: RGB, b: RGB) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const hueGap = (a: number, b: number) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b));
/** Greys, near-white and near-black aren't brand colours. */
const isNeutral = (c: RGB) => {
  const { s, l } = hsl(c);
  return s < 0.2 || l > 0.86 || l < 0.1;
};

const COLOR_RE = /#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b|rgba?\([^)]{5,40}\)|hsla?\([^)]{5,40}\)/g;

/** Scores the colours a site uses: declared theme colours and brand variables count most, button colours next, everything else a little. */
export function pickColors(html: string, css: string): { color: string | null; accent: string | null } {
  const scores: { c: RGB; score: number; accentish: number }[] = [];
  const add = (raw: string, score: number, accentish = 0) => {
    const c = parseColor(raw);
    if (!c || isNeutral(c)) return;
    const near = scores.find((x) => distance(x.c, c) < 28);
    if (near) {
      near.score += score;
      near.accentish += accentish;
    } else scores.push({ c, score, accentish });
  };

  for (const m of html.matchAll(/<meta[^>]+name=["'](theme-color|msapplication-TileColor)["'][^>]*>/gi)) {
    const content = /content=["']([^"']+)["']/i.exec(m[0])?.[1];
    if (content) add(content, m[1].toLowerCase() === "theme-color" ? 8 : 4);
  }
  const allCss = css + "\n" + [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => m[1]).join("\n") + "\n" + [...html.matchAll(/style=["']([^"']+)["']/gi)].map((m) => `x{${m[1]}}`).join("\n");

  // Brand-ish custom properties: --primary, --brand-color, --accent, --theme-main…
  for (const m of allCss.matchAll(/--([\w-]*(primary|brand|accent|secondary|main|theme|cta)[\w-]*)\s*:\s*([^;}]+)/gi)) {
    const name = m[1].toLowerCase();
    if (/(text|bg-light|light|lighter|hover|muted|subtle|50|100|200)$/.test(name)) continue;
    for (const c of m[3].match(COLOR_RE) || []) add(c, /accent|secondary/.test(name) ? 3 : 6, /accent|secondary/.test(name) ? 1 : 0);
  }
  // Rules for buttons, calls to action, navigation and headers.
  for (const m of allCss.matchAll(/([^{}]{1,300})\{([^{}]{1,2000})\}/g)) {
    const sel = m[1].toLowerCase();
    const important = /(\.btn|button|\.cta|primary|\.button|nav|header|\.brand|a:hover|\.navbar|\.hero)/.test(sel);
    for (const d of m[2].matchAll(/(background(?:-color)?|color|border-color|fill)\s*:\s*([^;]+)/gi)) {
      const bg = d[1].toLowerCase().startsWith("background") || d[1].toLowerCase() === "fill";
      for (const c of d[2].match(COLOR_RE) || []) add(c, important ? (bg ? 2.5 : 1.2) : 0.25);
    }
  }
  if (!scores.length) return { color: null, accent: null };
  scores.sort((a, b) => b.score - a.score);
  const primary = scores[0];
  const ph = hsl(primary.c).h;
  const accent = scores
    .slice(1)
    .filter((x) => hueGap(hsl(x.c).h, ph) >= 25 && x.score >= Math.min(1.5, primary.score / 4))
    .sort((a, b) => b.accentish - a.accentish || b.score - a.score)[0];
  return { color: toHex(primary.c), accent: accent ? toHex(accent.c) : null };
}

// ---------- Fonts ----------

const SERIF = /georgia|times|garamond|playfair|merriweather|lora|baskerville|cormorant|crimson|pt serif|noto serif|source serif|libre caslon|dm serif|fraunces|spectral|serif$/;
const ROUNDED = /nunito|quicksand|varela round|comfortaa|fredoka|rounded|baloo|mplus|m plus|poppins rounded|sniglet/;
const GEOMETRIC = /montserrat|poppins|futura|avenir|raleway|josefin|century gothic|gotham|outfit|urbanist|lexend|dm sans|jost|manrope|sora|red hat|space grotesk|figtree|syne|kumbh/;

/** The site's main text font and the closest of our font styles. */
export function pickFont(html: string, css: string): { font: FontId; name: string } {
  const all = css + "\n" + [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => m[1]).join("\n");
  const families: string[] = [];
  for (const m of all.matchAll(/(?:^|[}\s,])(html|body|:root)\s*(?:,[^{]*)?\{([^}]*)\}/gi))
    for (const f of m[2].matchAll(/font-family\s*:\s*([^;}]+)/gi)) families.push(f[1]);
  for (const m of all.matchAll(/--[\w-]*font[\w-]*(?:body|sans|base|primary|main|text)?[\w-]*\s*:\s*([^;}]+)/gi)) families.push(m[1]);
  // Google Fonts links name the families directly.
  for (const m of html.matchAll(/fonts\.googleapis\.com\/css2?\?family=([^"'&:]+)/gi)) families.push(decodeURIComponent(m[1]).replace(/\+/g, " "));
  for (const raw of families) {
    const first = raw.split(",")[0].replace(/["']/g, "").replace(/!important/, "").trim();
    if (!first || /^var\(|^(inherit|initial|unset|revert|revert-layer|-apple-system|blinkmacsystemfont|system-ui|ui-sans-serif|sans-serif|serif|monospace)$/i.test(first)) continue;
    const n = first.toLowerCase();
    const font: FontId = SERIF.test(n) ? "classic" : ROUNDED.test(n) ? "rounded" : GEOMETRIC.test(n) ? "geometric" : "modern";
    return { font, name: first.slice(0, 60) };
  }
  return { font: "modern", name: "" };
}

// ---------- Logo and name ----------

const attr = (tag: string, name: string) => new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(tag)?.slice(1).find((x) => x !== undefined) ?? null;
const decode = (s: string) => s.replace(/&amp;/g, "&").replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#x27;/g, "'");

/** Logo candidates, best first: the site's declared organisation logo, a "logo" image in the header, then its icons. */
export function logoCandidates(html: string, base: string): string[] {
  const out: string[] = [];
  const pushInline = (svg: string) => {
    if (svg.length > 200_000 || /<use\b/i.test(svg)) return; // <use> points at sprites we don't have
    const doc = /\sxmlns=/.test(svg.slice(0, 300)) ? svg : svg.replace(/^<svg\b/i, '<svg xmlns="http://www.w3.org/2000/svg"');
    const uri = `data:image/svg+xml;base64,${Buffer.from(doc).toString("base64")}`;
    if (!out.includes(uri)) out.push(uri);
  };
  const push = (u: string | null | undefined) => {
    if (!u) return;
    try {
      const abs = new URL(decode(u.trim()), base).toString();
      if (/^https:/.test(abs) && !out.includes(abs)) out.push(abs);
    } catch {
      /* skip */
    }
  };
  // JSON-LD Organization / LocalBusiness "logo".
  for (const m of html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    for (const l of m[1].matchAll(/"logo"\s*:\s*(?:"([^"]+)"|\{[^}]*?"(?:url|contentUrl)"\s*:\s*"([^"]+)")/g)) push(l[1] || l[2]);
  }
  push(/<meta[^>]+property=["']og:logo["'][^>]*>/i.exec(html) && attr(/<meta[^>]+property=["']og:logo["'][^>]*>/i.exec(html)![0], "content"));
  // <img> whose class, id, alt or file name says logo, preferring ones inside <header>/<nav>.
  const header = /<header[\s\S]*?<\/header>/i.exec(html)?.[0] || /<nav[\s\S]*?<\/nav>/i.exec(html)?.[0] || "";
  for (const scope of [header, html]) {
    for (const m of scope.matchAll(/<img\b[^>]*>/gi)) {
      const tag = m[0];
      const hint = `${attr(tag, "class") || ""} ${attr(tag, "id") || ""} ${attr(tag, "alt") || ""} ${attr(tag, "src") || ""}`.toLowerCase();
      if (/logo|brand/.test(hint) && !/partner|client|footer-logo|payment|sponsor/.test(hint)) push(attr(tag, "src") || attr(tag, "data-src"));
    }
  }
  // A logo drawn inline in the header: an <svg> inside a logo/home link, or labelled as the logo.
  for (const m of header.matchAll(/<a\b[^>]*>[\s\S]*?<\/a>/gi)) {
    const open = /^<a\b[^>]*>/i.exec(m[0])![0].toLowerCase();
    if (!/logo|brand|home|href=["']\/["']/.test(open)) continue;
    const svg = /<svg\b[\s\S]*?<\/svg>/i.exec(m[0])?.[0];
    if (svg) pushInline(svg);
  }
  for (const m of header.matchAll(/<svg\b[^>]*>[\s\S]*?<\/svg>/gi)) if (/logo|brand/i.test(/^<svg\b[^>]*>/i.exec(m[0])![0])) pushInline(m[0]);
  // Icons, biggest first.
  const icons = [...html.matchAll(/<link\b[^>]*rel=["'][^"']*(apple-touch-icon|icon)[^"']*["'][^>]*>/gi)].map((m) => {
    const sizes = attr(m[0], "sizes") || "";
    const size = Math.max(0, ...sizes.split(/\s+/).map((x) => parseInt(x, 10) || 0));
    const href = attr(m[0], "href");
    const svg = /\.svg(\?|$)/i.test(href || "") || /svg/i.test(attr(m[0], "type") || "");
    return { href, score: svg ? 1000 : m[1].toLowerCase() === "apple-touch-icon" ? 500 + size : size };
  });
  icons.sort((a, b) => b.score - a.score).forEach((i) => push(i.href));
  push("/favicon.ico");
  return out.slice(0, 8);
}

export function pickName(html: string, host: string): string {
  const site = /<meta[^>]+property=["']og:site_name["'][^>]*>/i.exec(html) || /<meta[^>]+name=["']application-name["'][^>]*>/i.exec(html);
  const fromMeta = site && attr(site[0], "content");
  if (fromMeta?.trim()) return decode(fromMeta).trim().slice(0, 80);
  const title = decode(/<title[^>]*>([^<]{1,200})<\/title>/i.exec(html)?.[1] || "").trim();
  if (title) {
    const parts = title.split(/\s+[|–—:·-]\s+/).map((p) => p.trim()).filter(Boolean);
    // Sites usually put their name first, after any generic word:
    // "Home | Acme Dental" → "Acme Dental"; "Acme Dental | Pune" and "Acme Dental - Best dentist in Pune" → "Acme Dental".
    const best = parts.find((p) => !/^(home|home ?page|welcome|official (web)?site)$/i.test(p)) || parts[0];
    if (best) return best.slice(0, 80);
  }
  return host.replace(/^www\./, "").split(".")[0].replace(/^./, (c) => c.toUpperCase());
}

/** Raster images under 96px on their longest side (ICO files are treated as small). */
export function tooSmall(type: string, bytes: Buffer): boolean {
  if (type === "image/x-icon") return true;
  if (type === "image/png" && bytes.length >= 24) return Math.max(bytes.readUInt32BE(16), bytes.readUInt32BE(20)) < 96;
  if (type === "image/gif" && bytes.length >= 10) return Math.max(bytes.readUInt16LE(6), bytes.readUInt16LE(8)) < 96;
  return false;
}

// ---------- Fetching ----------

const UA = { "User-Agent": "Mozilla/5.0 (compatible; HelpHaiBot/1.0; +https://helphai.in)", Accept: "text/html,application/xhtml+xml,*/*;q=0.8" };

export function normalizeSiteUrl(input: string): string {
  const v = input.trim();
  if (!v) throw new BrandImportError("Enter your website address.");
  let u: URL;
  try {
    u = new URL(/^https?:\/\//i.test(v) ? v : `https://${v}`);
  } catch {
    throw new BrandImportError("That doesn't look like a website address.");
  }
  if (u.protocol === "http:") u.protocol = "https:";
  return u.toString();
}

async function fetchText(url: string, maxBytes: number) {
  return guardedFetch(url, { headers: UA }, { timeoutMs: 8_000, maxBytes, redirects: 4 });
}

/** Reads the website and suggests the widget's look. */
export async function importBrand(input: string): Promise<BrandSuggestion> {
  const url = normalizeSiteUrl(input);
  let page;
  try {
    page = await fetchText(url, 2_000_000);
  } catch (e) {
    if (e instanceof NetError && (e.code === "blocked_url" || e.code === "blocked_address")) throw new BrandImportError("That address can't be used. Enter your public website.");
    throw new BrandImportError(`Couldn't open ${new URL(url).hostname}. Check the address, and that the site is public and uses https.`);
  }
  if (page.status >= 400) throw new BrandImportError(`The website answered with an error (HTTP ${page.status}).`);
  const base = page.url || url;
  const html = page.text;

  // Up to three stylesheets, where most of a site's colours live.
  const sheets = [...html.matchAll(/<link\b[^>]*rel=["'][^"']*stylesheet[^"']*["'][^>]*>/gi)]
    .map((m) => attr(m[0], "href"))
    .filter((h): h is string => !!h && !/fonts\.googleapis|font-awesome|fontawesome|bootstrap-icons|cdnjs/i.test(h))
    .slice(0, 3);
  const css = (
    await Promise.all(
      sheets.map(async (h) => {
        try {
          const r = await fetchText(new URL(decode(h), base).toString(), 600_000);
          return r.status < 400 ? r.text : "";
        } catch {
          return "";
        }
      }),
    )
  ).join("\n");

  const { color, accent } = pickColors(html, css);
  const { font, name: fontName } = pickFont(html, css);
  let logo: string | null = null;
  let small: string | null = null;
  for (const candidate of logoCandidates(html, base)) {
    try {
      let bytes: Buffer;
      if (candidate.startsWith("data:")) bytes = Buffer.from(candidate.slice(candidate.indexOf(",") + 1), "base64");
      else {
        const r = await guardedFetch(candidate, { headers: { ...UA, Accept: "image/*" } }, { timeoutMs: 6_000, maxBytes: 300_000, redirects: 3 });
        if (r.status >= 400 || !r.bytes) continue;
        bytes = r.bytes;
      }
      const type = checkLogo(bytes);
      const uri = toDataUri(type, bytes);
      // Favicons are often 16-32px: fine as a last resort, blurry as a splash logo.
      if (tooSmall(type, bytes)) {
        small ??= uri;
        continue;
      }
      logo = uri;
      break;
    } catch (e) {
      if (!(e instanceof NetError || e instanceof LogoError)) throw e;
    }
  }
  logo ??= small;
  return {
    url: base,
    name: pickName(html, new URL(base).hostname),
    logo,
    color,
    accent,
    font,
    fontName,
    // Logos are mostly drawn for white backgrounds, so a light header shows them best.
    header: logo ? "light" : "solid",
  };
}
