import { AGENT_PROFILE } from "@/lib/ucp";

export const dynamic = "force-static";

/** Filewell's public UCP agent profile; stores fetch it to negotiate what Filewell may call. */
export function GET() {
  return new Response(JSON.stringify(AGENT_PROFILE, null, 2), {
    headers: { "content-type": "application/json", "cache-control": "public, max-age=3600", "access-control-allow-origin": "*" },
  });
}
