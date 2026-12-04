import { getAssistantByPublicKey } from "@/lib/assistants";
import { getLogo } from "@/lib/brand-logo";

export const runtime = "nodejs";

/** The assistant's company logo. Versioned by ?v=<hash>, so it can be cached for a long time. */
export async function GET(req: Request, { params }: { params: Promise<{ key: string }> }) {
  const a = getAssistantByPublicKey((await params).key);
  const logo = a ? getLogo(a.id) : undefined;
  if (!logo) return new Response("Not found", { status: 404 });
  const versioned = new URL(req.url).searchParams.get("v") === logo.hash;
  return new Response(new Uint8Array(logo.data), {
    headers: {
      "Content-Type": logo.mime,
      "Cache-Control": versioned ? "public, max-age=31536000, immutable" : "public, max-age=300",
      ETag: `"${logo.hash}"`,
      // Opened directly, an SVG still can't run anything or load anything.
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox",
      "X-Content-Type-Options": "nosniff",
      "Cross-Origin-Resource-Policy": "cross-origin",
      "Access-Control-Allow-Origin": "*",
    },
  });
}
