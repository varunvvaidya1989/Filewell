import { ImageResponse } from "next/og";
import { getAssistantByPublicKey } from "@/lib/assistants";
import { ICON_SIZES, iconPicture, type IconSize } from "@/lib/app-install";

export const runtime = "nodejs";

/**
 * PNG app icon: the character's portrait on the brand colour. The portrait stays inside the
 * central 70% so Android can crop the icon to any shape (maskable icons).
 */
export async function GET(_req: Request, { params }: { params: Promise<{ key: string; size: string }> }) {
  const { key, size: raw } = await params;
  const size = Number(raw) as IconSize;
  if (!ICON_SIZES.includes(size)) return new Response("Not found", { status: 404 });
  const a = getAssistantByPublicKey(key);
  if (!a) return new Response("Not found", { status: 404 });
  const picture = await iconPicture(a);
  const inner = Math.round(size * 0.66);
  const ring = Math.max(2, Math.round(size * 0.02));
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: a.brand_color }}>
        <div
          style={{
            width: inner,
            height: inner,
            borderRadius: "50%",
            overflow: "hidden",
            display: "flex",
            background: "#ffffff",
            border: `${ring}px solid rgba(255,255,255,0.9)`,
          }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={picture} width={inner} height={inner} style={{ width: "100%", height: "100%", objectFit: "cover" }} alt="" />
        </div>
      </div>
    ),
    { width: size, height: size, headers: { "Cache-Control": "public, max-age=86400" } },
  );
}
