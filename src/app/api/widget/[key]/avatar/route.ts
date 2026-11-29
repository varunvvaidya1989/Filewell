import { getAssistantByPublicKey } from "@/lib/assistants";
import { avatarSvg } from "@/lib/character";

// The assistant's character avatar, used by the embed launcher bubble.
export async function GET(_req: Request, { params }: { params: Promise<{ key: string }> }) {
  const a = getAssistantByPublicKey((await params).key);
  if (!a) return new Response("Not found", { status: 404 });
  if (a.logo_url) return Response.redirect(a.logo_url, 302);
  return new Response(avatarSvg(a.avatar_seed, a.brand_color), {
    headers: { "Content-Type": "image/svg+xml", "Cache-Control": "public, max-age=300", "Access-Control-Allow-Origin": "*" },
  });
}
