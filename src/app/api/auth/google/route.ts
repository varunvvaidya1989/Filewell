import { NextResponse } from "next/server";
import { googleConfigured } from "@/lib/google";
import { beginGoogleLogin, LOGIN_STATE_COOKIE, type LoginErrorCode } from "@/lib/google-login";
import { clientIp, rateLimit } from "@/lib/ratelimit";

export const runtime = "nodejs";

const appUrl = () => (process.env.APP_URL || "http://localhost:3000").replace(/\/$/, "");
const toLogin = (error: LoginErrorCode) => NextResponse.redirect(`${appUrl()}/login?error=${encodeURIComponent(error)}`);

/** "Continue with Google": sends the browser to Google's account chooser. */
export async function GET(req: Request) {
  if (!googleConfigured()) return toLogin("not_set_up");
  if (!rateLimit(`glogin:${clientIp(req)}`, 30, 10 * 60_000)) return toLogin("too_many");
  const { state, url } = beginGoogleLogin(new URL(req.url).searchParams.get("next"));
  const res = NextResponse.redirect(url);
  res.cookies.set(LOGIN_STATE_COOKIE, state, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/api/auth/google",
    maxAge: 600,
  });
  return res;
}
