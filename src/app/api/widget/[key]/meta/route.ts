import { getAssistantByPublicKey } from "@/lib/assistants";
import { textOn } from "@/lib/color";

// Public character info for the embed launcher (name, colour, avatar URL).
export async function GET(req: Request, { params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  const a = getAssistantByPublicKey(key);
  const headers = { "Access-Control-Allow-Origin": "*", "Cache-Control": "public, max-age=60" };
  if (!a || !a.widget_enabled) return Response.json({ enabled: false }, { status: 404, headers });
  const origin = new URL(req.url).origin;
  return Response.json(
    {
      enabled: true,
      name: a.character_name,
      role: a.character_role,
      brand: a.brand_name || a.name,
      color: a.brand_color,
      textColor: textOn(a.brand_color),
      avatar: `${origin}/api/widget/${encodeURIComponent(key)}/avatar?v=${encodeURIComponent(a.avatar_seed + a.logo_url)}`,
    },
    { headers },
  );
}
