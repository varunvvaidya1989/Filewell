import { NextResponse } from "next/server";
import { currentUser } from "@/lib/auth";
import { GoogleAuthError } from "@/lib/google";
import { finishGoogleSignIn, SignInError } from "@/lib/google-signin";

export const runtime = "nodejs";

const appUrl = () => (process.env.APP_URL || "http://localhost:3000").replace(/\/$/, "");
const done = (error?: string) => NextResponse.redirect(`${appUrl()}/connect/done${error ? `?error=${encodeURIComponent(error)}` : ""}`);

/** Google redirects here after sign-in (one URL for every assistant; the state says which one). */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const state = q.get("state") || "";
  const code = q.get("code") || "";
  if (q.get("error")) return done(q.get("error") === "access_denied" ? "Google access wasn't allowed." : "Google sign-in didn't finish.");
  if (!state || !code) return done("Google sign-in didn't finish.");
  try {
    const user = await currentUser();
    const { returnTo } = await finishGoogleSignIn({ state, code, currentUserId: user?.id ?? null });
    // Only relative paths inside the app.
    return NextResponse.redirect(`${appUrl()}${returnTo.startsWith("/") && !returnTo.startsWith("//") ? returnTo : "/connect/done"}`);
  } catch (e) {
    if (e instanceof SignInError) return done(e.message);
    if (e instanceof GoogleAuthError) return done(e.code === "no_refresh_token" ? e.message : "Google sign-in failed. Please try again.");
    console.error("[google:callback]", e);
    return done("Something went wrong. Please try again.");
  }
}
