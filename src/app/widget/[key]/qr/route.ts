import QRCode from "qrcode";
import { getAssistantByPublicKey } from "@/lib/assistants";
import { appPaths } from "@/lib/app-install";
import { appUrl } from "@/lib/config";

export const runtime = "nodejs";

/** QR code for the assistant's app link. ?format=png|svg, &download=1 to save it as a file. */
export async function GET(req: Request, { params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  const a = getAssistantByPublicKey(key);
  if (!a || !a.widget_enabled) return new Response("Not found", { status: 404 });
  const sp = new URL(req.url).searchParams;
  const format = sp.get("format") === "svg" ? "svg" : "png";
  const link = `${appUrl()}${appPaths(a.public_key).base}`;
  const opts = { margin: 2, errorCorrectionLevel: "M" as const, color: { dark: "#111827", light: "#ffffff" } };
  const filename = `${(a.brand_name || a.name).replace(/[^\w-]+/g, "-").toLowerCase() || "assistant"}-qr.${format}`;
  const headers: Record<string, string> = { "Cache-Control": "public, max-age=3600" };
  if (sp.get("download")) headers["Content-Disposition"] = `attachment; filename="${filename}"`;
  if (format === "svg") {
    return new Response(await QRCode.toString(link, { ...opts, type: "svg" }), { headers: { ...headers, "Content-Type": "image/svg+xml" } });
  }
  const png = await QRCode.toBuffer(link, { ...opts, type: "png", width: 1000 });
  return new Response(new Uint8Array(png), { headers: { ...headers, "Content-Type": "image/png" } });
}
