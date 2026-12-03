import { z } from "zod";
import { route, json, authed, HttpError } from "@/lib/api";
import { requireAssistantApi } from "@/lib/access";
import { db } from "@/lib/db";
import { getConnectionFor } from "@/lib/connections";
import { applyDraft, startDraft, type DraftDoc } from "@/lib/agent/providers/scheduler/draft";
import { parseHhmm } from "@/lib/agent/providers/scheduler/time";
import { requireSchedulerPlan, schedulerSetup } from "@/lib/scheduler-admin";

export const runtime = "nodejs";

const calendar = z.object({ connectionId: z.string().min(1).max(64), calendarId: z.string().min(1).max(300), name: z.string().trim().min(1).max(80) });

/** "Draft my setup": reads the chosen calendars, the playbook and the knowledge base in the background. */
export const POST = route<{ id: string }>(async (req, { id }) => {
  const user = await authed();
  const { assistant } = requireAssistantApi(user, id, "manage");
  requireSchedulerPlan(assistant);
  const { calendars } = z.object({ calendars: z.array(calendar).max(20) }).parse(await req.json());
  for (const c of calendars) if (!getConnectionFor(id, c.connectionId, "calendar")) throw new HttpError(400, "Unknown Google connection");
  const draftId = startDraft(id, calendars);
  return json({ draftId }, 202);
});

const hm = z.string().refine((s) => parseHhmm(s) != null, "Use HH:MM");
const note = z.string().max(300).nullable();
const draftDoc = z.object({
  input: z.object({ calendars: z.array(calendar).max(20) }),
  resources: z.array(z.object({ name: z.string().trim().min(1).max(80), calendar: calendar.nullable(), review_note: note })).max(50),
  services: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(80),
        aliases: z.array(z.string().max(60)).max(10),
        duration_min: z.number().int().min(5).max(600),
        buffer_after_min: z.number().int().min(0).max(240),
        price_text: z.string().max(80).nullable(),
        resources: z.array(z.string().max(80)).max(50),
        review_note: note,
      }),
    )
    .max(100),
  hours: z.array(z.object({ weekday: z.number().int().min(0).max(6), open: hm, close: hm, review_note: note })).max(50),
  settings: z.object({
    min_notice_min: z.number().int().min(0).max(10080),
    cancel_window_min: z.number().int().min(0).max(10080),
    booking_window_days: z.number().int().min(1).max(365),
    slot_step_min: z.number().int().min(5).max(120),
    review_note: note,
  }),
});

/** Applies a reviewed draft (the owner may have edited it) and turns booking on. */
export const PUT = route<{ id: string }>(async (req, { id }) => {
  const user = await authed();
  const { assistant } = requireAssistantApi(user, id, "manage");
  requireSchedulerPlan(assistant);
  const body = z.object({ draftId: z.string().min(1).max(64), draft: draftDoc }).parse(await req.json());
  for (const r of body.draft.resources) if (r.calendar && !getConnectionFor(id, r.calendar.connectionId, "calendar")) throw new HttpError(400, "Unknown Google connection");
  if (!body.draft.services.length || !body.draft.hours.length) throw new HttpError(400, "Keep at least one service and opening hours");
  try {
    applyDraft(id, body.draftId, body.draft as DraftDoc);
  } catch (e) {
    if (e instanceof Error && e.message === "This draft can't be applied") throw new HttpError(409, e.message);
    throw e;
  }
  return json(schedulerSetup(id));
});

export const DELETE = route<{ id: string }>(async (req, { id }) => {
  const user = await authed();
  requireAssistantApi(user, id, "manage");
  const draftId = new URL(req.url).searchParams.get("draft") || "";
  db().prepare("UPDATE sched_drafts SET status = 'discarded' WHERE id = ? AND assistant_id = ? AND status IN ('ready','failed','running')").run(draftId, id);
  return json({ ok: true });
});
