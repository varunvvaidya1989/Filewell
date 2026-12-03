import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { startSession } from "@/lib/auth";
import { GoogleAuthError } from "@/lib/google";
import { finishGoogleLogin, GoogleLoginError, LOGIN_STATE_COOKIE, type LoginErrorCode } from "@/lib/google-login";

export const runtime = "nodejs";

const appUrl = () => (process.env.APP_URL || "http://localhost:3000").replace(/\/$/, "");
const toLogin = (error: LoginErrorCode) => NextResponse.redirect(`${appUrl()}/login?error=${encodeURIComponent(error)}`);

/** Google sends the browser here after "Continue with Google". */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const jar = await cookies();
  const browserState = jar.get(LOGIN_STATE_COOKIE)?.value;
  jar.delete({ name: LOGIN_STATE_COOKIE, path: "/api/auth/google" });
  if (q.get("error")) return toLogin(q.get("error") === "access_denied" ? "cancelled" : "unfinished");
  const state = q.get("state") || "";
  const code = q.get("code") || "";
  if (!state || !code) return toLogin("unfinished");
  try {
    const { user, next } = await finishGoogleLogin({ state, code, browserState });
    await startSession(user.id);
    return NextResponse.redirect(`${appUrl()}${next}`);
  } catch (e) {
    if (e instanceof GoogleLoginError) return toLogin(e.code);
    if (e instanceof GoogleAuthError) return toLogin("failed");
    console.error("[google:login]", e);
    return toLogin("failed");
  }
}
