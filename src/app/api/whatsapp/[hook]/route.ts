import { channelByHook, handleWebhook, verifySignature } from "@/lib/whatsapp";

export const runtime = "nodejs";

type Ctx = { params: Promise<{ hook: string }> };

// Meta's one-time webhook verification: echo hub.challenge when the verify token matches.
export async function GET(req: Request, { params }: Ctx) {
  const channel = channelByHook((await params).hook);
  const sp = new URL(req.url).searchParams;
  if (channel && sp.get("hub.mode") === "subscribe" && sp.get("hub.verify_token") === channel.verify_token)
    return new Response(sp.get("hub.challenge") || "", { status: 200, headers: { "Content-Type": "text/plain" } });
  return new Response("Forbidden", { status: 403 });
}

// Inbound messages. Acknowledge fast (Meta retries slow or failed deliveries), then reply in the background.
export async function POST(req: Request, { params }: Ctx) {
  const channel = channelByHook((await params).hook);
  if (!channel) return new Response("Not found", { status: 404 });
  const raw = await req.text();
  if (!verifySignature(channel, raw, req.headers.get("x-hub-signature-256"))) return new Response("Invalid signature", { status: 401 });
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return new Response("Bad JSON", { status: 400 });
  }
  void handleWebhook(channel, body as Parameters<typeof handleWebhook>[1]);
  return new Response("EVENT_RECEIVED", { status: 200 });
}
