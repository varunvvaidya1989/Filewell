import "server-only";
import crypto from "node:crypto";
import type { Assistant } from "./db";
import { avatarSvg } from "./character";

/**
 * Each assistant's share link (/widget/<key>) doubles as an installable web app:
 * its own manifest, icons and service worker, all scoped to that link.
 */

export const ICON_SIZES = [180, 192, 512] as const;
export type IconSize = (typeof ICON_SIZES)[number];

export const appPaths = (key: string) => {
  const base = `/widget/${encodeURIComponent(key)}`;
  return {
    base,
    manifest: `${base}/manifest.webmanifest`,
    serviceWorker: `${base}/sw.js`,
    icon: (size: IconSize, v: string) => `${base}/app-icon/${size}?v=${v}`,
    qr: (format: "png" | "svg") => `${base}/qr?format=${format}`,
    poster: `${base}/poster`,
  };
};

/** Changes whenever the icon would look different, so phones fetch the new one. */
export const iconVersion = (a: Pick<Assistant, "avatar_seed" | "logo_url" | "brand_color">) =>
  crypto.createHash("sha1").update(`${a.avatar_seed}|${a.logo_url}|${a.brand_color}`).digest("hex").slice(0, 10);

export function appNames(a: Pick<Assistant, "character_name" | "brand_name" | "name">) {
  const brand = a.brand_name || a.name;
  const name = `${a.character_name} · ${brand}`.slice(0, 60);
  // Home-screen labels get truncated around 12 characters.
  const shortName = (a.character_name.length <= 12 ? a.character_name : brand).slice(0, 12);
  return { name, shortName, brand };
}

const toDataUri = (type: string, data: Buffer) => `data:${type};base64,${data.toString("base64")}`;

/**
 * The picture used in the icon: the custom avatar image if it can be fetched (PNG, JPEG or SVG),
 * otherwise the generated character portrait.
 */
export async function iconPicture(a: Pick<Assistant, "avatar_seed" | "logo_url" | "brand_color">): Promise<string> {
  if (a.logo_url) {
    try {
      const res = await fetch(a.logo_url, { signal: AbortSignal.timeout(5000) });
      const type = (res.headers.get("content-type") || "").split(";")[0].trim();
      if (res.ok && /^image\/(png|jpe?g|svg\+xml)$/.test(type)) {
        const buf = Buffer.from(await res.arrayBuffer());
        if (buf.length < 2_000_000) return toDataUri(type, buf);
      }
    } catch {
      /* fall back to the generated portrait */
    }
  }
  return toDataUri("image/svg+xml", Buffer.from(avatarSvg(a.avatar_seed, a.brand_color)));
}
