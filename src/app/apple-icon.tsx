import { ImageResponse } from "next/og";
import { markDataUri } from "@/lib/brand-mark";

// Home-screen icon (iOS adds its own rounded corners, so the tile is square here).
export const size = { width: 180, height: 180 };
export const contentType = "image/png";

export default function AppleIcon() {
  const src = markDataUri(180, 0);
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex" }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} width={180} height={180} alt="" />
      </div>
    ),
    { ...size },
  );
}
