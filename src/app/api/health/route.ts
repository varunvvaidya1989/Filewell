import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

// Used by Fly.io health checks: confirms the app is up and the database is readable.
export function GET() {
  try {
    db().prepare("SELECT 1").get();
    return Response.json({ ok: true });
  } catch (e) {
    return Response.json({ ok: false, error: (e as Error).message }, { status: 503 });
  }
}
