import { NextResponse } from "next/server";
import { route, json, authed, HttpError } from "@/lib/api";
import { requireAssistantApi } from "@/lib/access";
import { googleConfigured } from "@/lib/google";
import { beginGoogleSignIn, createConnectLink } from "@/lib/google-signin";
import { requireSchedulerPlan } from "@/lib/scheduler-admin";
import { requireRecordsPlan } from "@/lib/sheets-admin";

export const runtime = "nodejs";

const appUrl = () => (process.env.APP_URL || "http://localhost:3000").replace(/\/$/, "");

/**
 * Starts Google sign-in for this assistant (a browser navigation; redirects to Google).
 * `?purpose=sheets` asks only for drive.file (Sheets records); the default is the calendar.
 */
export const GET = route<{ id: string }>(async (req, { id }) => {
  const user = await authed();
  const { assistant } = requireAssistantApi(user, id, "manage");
  const purpose = new URL(req.url).searchParams.get("purpose") === "sheets" ? "sheets" : "calendar";
  if (purpose === "sheets") requireRecordsPlan(assistant);
  else requireSchedulerPlan(assistant);
  if (!googleConfigured()) throw new HttpError(503, "Google sign-in isn't set up on this server (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET)");
  const returnTo = purpose === "sheets" ? `/app/a/${id}/records?connected=1` : `/app/a/${id}/scheduler?connected=1`;
  return NextResponse.redirect(beginGoogleSignIn({ assistantId: id, userId: user.id, returnTo, purpose }));
});

/** Creates a single-use, 24-hour link the client can open to connect their own Google Calendar. */
export const POST = route<{ id: string }>(async (_req, { id }) => {
  const user = await authed();
  const { assistant } = requireAssistantApi(user, id, "manage");
  requireSchedulerPlan(assistant);
  const { token, expiresAt } = createConnectLink(id, user.id);
  return json({ url: `${appUrl()}/connect/${token}`, expiresAt });
});
