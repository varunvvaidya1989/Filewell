import { NextResponse } from "next/server";
import { route, json, authed, HttpError } from "@/lib/api";
import { requireAssistantApi } from "@/lib/access";
import { googleConfigured } from "@/lib/google";
import { beginGoogleSignIn, createConnectLink } from "@/lib/google-signin";
import { requireSchedulerPlan } from "@/lib/scheduler-admin";

export const runtime = "nodejs";

const appUrl = () => (process.env.APP_URL || "http://localhost:3000").replace(/\/$/, "");

/** Starts Google sign-in for this assistant (a browser navigation; redirects to Google). */
export const GET = route<{ id: string }>(async (_req, { id }) => {
  const user = await authed();
  const { assistant } = requireAssistantApi(user, id, "manage");
  requireSchedulerPlan(assistant);
  if (!googleConfigured()) throw new HttpError(503, "Google sign-in isn't set up on this server (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET)");
  return NextResponse.redirect(beginGoogleSignIn({ assistantId: id, userId: user.id, returnTo: `/app/a/${id}/scheduler?connected=1` }));
});

/** Creates a single-use, 24-hour link the client can open to connect their own Google account. */
export const POST = route<{ id: string }>(async (_req, { id }) => {
  const user = await authed();
  const { assistant } = requireAssistantApi(user, id, "manage");
  requireSchedulerPlan(assistant);
  const { token, expiresAt } = createConnectLink(id, user.id);
  return json({ url: `${appUrl()}/connect/${token}`, expiresAt });
});
