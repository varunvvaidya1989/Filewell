import { NextResponse } from "next/server";
import { googleConfigured } from "@/lib/google";
import { beginGoogleSignIn, findConnectLink } from "@/lib/google-signin";

export const runtime = "nodejs";

const appUrl = () => (process.env.APP_URL || "http://localhost:3000").replace(/\/$/, "");

/** A client opened a connect link and clicked "Connect": start Google sign-in for that one assistant. */
export async function GET(_req: Request, ctx: { params: Promise<{ token: string }> }) {
  const { token } = await ctx.params;
  const link = findConnectLink(token);
  if (!link || !googleConfigured()) return NextResponse.redirect(`${appUrl()}/connect/done?error=${encodeURIComponent("This link has expired or was already used. Ask for a new one.")}`);
  return NextResponse.redirect(beginGoogleSignIn({ assistantId: link.assistant_id, userId: null, connectLinkId: link.id, returnTo: "/connect/done" }));
}
