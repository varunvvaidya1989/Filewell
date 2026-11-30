import { getAssistantByPublicKey } from "@/lib/assistants";
import { appNames, appPaths, iconVersion, ICON_SIZES } from "@/lib/app-install";
import { isLocale } from "@/lib/i18n/widget";

export const runtime = "nodejs";

/** Web app manifest for one assistant, so its share link can be installed as an app. */
export async function GET(_req: Request, { params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  const a = getAssistantByPublicKey(key);
  if (!a || !a.widget_enabled) return new Response("Not found", { status: 404 });
  const p = appPaths(a.public_key);
  const { name, shortName, brand } = appNames(a);
  const v = iconVersion(a);
  const icons = ICON_SIZES.filter((s) => s !== 180).flatMap((size) => [
    { src: p.icon(size, v), sizes: `${size}x${size}`, type: "image/png", purpose: "any" },
    // The icon keeps the portrait inside the safe zone, so it also works as a maskable icon.
    { src: p.icon(size, v), sizes: `${size}x${size}`, type: "image/png", purpose: "maskable" },
  ]);
  const manifest = {
    id: p.base,
    name,
    short_name: shortName,
    description: `Chat with ${a.character_name}, ${brand}'s AI assistant.`,
    start_url: `${p.base}?app=1`,
    scope: p.base,
    display: "standalone",
    orientation: "portrait",
    background_color: "#ffffff",
    theme_color: a.brand_color,
    ...(isLocale(a.widget_language) ? { lang: a.widget_language } : {}),
    icons,
  };
  return new Response(JSON.stringify(manifest), {
    headers: { "Content-Type": "application/manifest+json; charset=utf-8", "Cache-Control": "public, max-age=300" },
  });
}
