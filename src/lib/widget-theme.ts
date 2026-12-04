import type { CSSProperties } from "react";
import { z } from "zod";
import { contrastRatio } from "./color";

/**
 * How an assistant's chat widget looks beyond its brand colour: header style, accent colour, font,
 * corner style, and whether a splash screen with the company logo plays when the chat opens.
 * Stored as JSON in assistants.widget_theme; the logo itself is in the brand_logos table and its
 * content hash is kept here as `logo` (so URLs change when it does).
 */

export const HEADER_STYLES = {
  solid: { label: "Solid", blurb: "Brand colour header" },
  gradient: { label: "Gradient", blurb: "Brand colour into accent" },
  light: { label: "Light", blurb: "White header, best for most logos" },
} as const;
export type HeaderStyle = keyof typeof HEADER_STYLES;

const INDIC = `"Nirmala UI", "Noto Sans Devanagari", "Noto Sans Bengali", "Noto Sans Tamil", "Noto Sans Telugu", "Noto Sans Kannada", "Noto Sans Gujarati", "Noto Sans Malayalam"`;

/** Font styles, as stacks of fonts people already have (no web-font downloads inside customers' sites). */
export const FONTS = {
  modern: { label: "Modern", stack: `"Plus Jakarta Sans Variable", ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, Arial, ${INDIC}, sans-serif` },
  geometric: { label: "Geometric", stack: `"Avenir Next", Avenir, Montserrat, Poppins, "Century Gothic", Futura, "Segoe UI", system-ui, ${INDIC}, sans-serif` },
  rounded: { label: "Rounded", stack: `ui-rounded, "SF Pro Rounded", Nunito, "Varela Round", Quicksand, "Segoe UI", system-ui, ${INDIC}, sans-serif` },
  classic: { label: "Classic serif", stack: `Georgia, "Iowan Old Style", "Palatino Linotype", Palatino, "Times New Roman", ${INDIC}, serif` },
} as const;
export type FontId = keyof typeof FONTS;

export const CORNERS = {
  rounded: { label: "Rounded", bubble: "1.125rem", control: "0.75rem" },
  soft: { label: "Soft", bubble: "0.625rem", control: "0.5rem" },
  sharp: { label: "Sharp", bubble: "0.25rem", control: "0.25rem" },
} as const;
export type Corners = keyof typeof CORNERS;

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Use a hex colour like #4f46e5");

export const themeSchema = z.object({
  header: z.enum(Object.keys(HEADER_STYLES) as [HeaderStyle, ...HeaderStyle[]]),
  accent: z.union([z.literal(""), hex]),
  font: z.enum(Object.keys(FONTS) as [FontId, ...FontId[]]),
  corners: z.enum(Object.keys(CORNERS) as [Corners, ...Corners[]]),
  splash: z.boolean(),
  /** Content hash of the company logo, or "" for none. Set by the server, not the client. */
  logo: z.string().regex(/^[a-f0-9]{0,32}$/),
  /** The website the look was matched from, for "Match again". */
  source: z.string().max(300),
});
export type WidgetTheme = z.infer<typeof themeSchema>;

export const DEFAULT_THEME: WidgetTheme = { header: "solid", accent: "", font: "modern", corners: "rounded", splash: true, logo: "", source: "" };

/** Reads a stored theme, keeping each valid field and defaulting the rest (old rows, hand edits). */
export function parseTheme(json: string | null | undefined): WidgetTheme {
  let raw: Record<string, unknown> = {};
  try {
    const v = JSON.parse(json || "{}");
    if (v && typeof v === "object") raw = v as Record<string, unknown>;
  } catch {
    /* default */
  }
  const out = { ...DEFAULT_THEME };
  for (const k of Object.keys(DEFAULT_THEME) as (keyof WidgetTheme)[]) {
    const r = themeSchema.shape[k].safeParse(raw[k]);
    if (r.success) (out as Record<string, unknown>)[k] = r.data;
  }
  return out;
}

const DARK = "#0f172a";

/** Text colour that reads on every colour in `bgs` (white or near-black: the one with the better worst case). */
export function textOnAll(...bgs: string[]): string {
  const worst = (fg: string) => Math.min(...bgs.map((b) => contrastRatio(b, fg)));
  return worst("#ffffff") >= worst(DARK) ? "#ffffff" : DARK;
}

/** The header's background and text colours for a theme. */
export function headerColors(theme: Pick<WidgetTheme, "header" | "accent">, color: string): { background: string; color: string; light: boolean } {
  if (theme.header === "light") return { background: "#ffffff", color: DARK, light: true };
  const fg = textOnAll(color);
  // Text sits on the left (the brand colour); only icons reach the accent end, and they need 3:1.
  // If the accent can't carry the same text colour, keep the header solid so it stays readable.
  if (theme.header === "gradient" && theme.accent && theme.accent.toLowerCase() !== color.toLowerCase() && contrastRatio(theme.accent, fg) >= 3)
    return { background: `linear-gradient(135deg, ${color} 0%, ${theme.accent} 100%)`, color: fg, light: false };
  return { background: color, color: fg, light: false };
}

/** CSS variables and font for the widget's root element. */
export function themeStyle(theme: WidgetTheme): CSSProperties {
  const c = CORNERS[theme.corners];
  return { fontFamily: FONTS[theme.font].stack, ["--hh-bubble" as string]: c.bubble, ["--hh-control" as string]: c.control };
}
