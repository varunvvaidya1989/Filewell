import { getAssistantByPublicKey } from "@/lib/assistants";
import { textOn } from "@/lib/color";
import { resolveLocale, t } from "@/lib/i18n/widget";

// Public character info for the embed launcher (name, colour, avatar URL, launcher text).
// ?lang= carries the visitor's browser languages, e.g. "hi-IN,en".
export async function GET(req: Request, { params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  const a = getAssistantByPublicKey(key);
  const headers = { "Access-Control-Allow-Origin": "*", "Cache-Control": "public, max-age=60", Vary: "Accept-Language" };
  if (!a || !a.widget_enabled) return Response.json({ enabled: false }, { status: 404, headers });
  const url = new URL(req.url);
  const locale = resolveLocale(a.widget_language, url.searchParams.get("lang") || req.headers.get("accept-language"));
  const vars = { name: a.character_name, brand: a.brand_name || a.name };
  return Response.json(
    {
      enabled: true,
      name: a.character_name,
      role: a.character_role,
      brand: vars.brand,
      color: a.brand_color,
      textColor: textOn(a.brand_color),
      avatar: `${url.origin}/api/widget/${encodeURIComponent(key)}/avatar?v=${encodeURIComponent(a.avatar_seed + a.logo_url)}`,
      lang: locale,
      text: {
        teaser: t(locale, "teaser", vars),
        chatWith: t(locale, "chatWith", vars),
        openChat: t(locale, "openChat", vars),
        dismiss: t(locale, "dismiss"),
        chatFrameTitle: t(locale, "chatFrameTitle"),
      },
    },
    { headers },
  );
}
