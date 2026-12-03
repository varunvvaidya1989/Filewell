import { z } from "zod";
import { route, json, authed, HttpError } from "@/lib/api";
import { requireAssistantApi } from "@/lib/access";
import { db, now } from "@/lib/db";
import { BookingError, cancelConfirmed, getBooking, listBookings, syncBooking } from "@/lib/agent/providers/scheduler/bookings";

export const runtime = "nodejs";

export const GET = route<{ id: string }>(async (req, { id }) => {
  const user = await authed();
  requireAssistantApi(user, id, "inbox");
  const all = new URL(req.url).searchParams.get("all") === "1";
  return json({ bookings: listBookings(id, { includeCancelled: all }) });
});

const patch = z.object({ bookingId: z.string().min(1).max(64), action: z.enum(["cancel", "completed", "no_show"]) });

/** The team cancels a booking (the calendar event is removed) or marks it done / no-show. */
export const PATCH = route<{ id: string }>(async (req, { id }) => {
  const user = await authed();
  const { assistant } = requireAssistantApi(user, id, "reply");
  const body = patch.parse(await req.json());
  const b = getBooking(id, body.bookingId);
  if (!b) throw new HttpError(404, "Booking not found");
  if (body.action === "cancel") {
    try {
      cancelConfirmed(id, b.id);
    } catch (e) {
      if (e instanceof BookingError) throw new HttpError(409, e.message);
      throw e;
    }
    if (b.ext_event_id && !b.test) await syncBooking(id, b.id, "delete", { tz: assistant.timezone || "Asia/Kolkata" });
  } else {
    if (b.status !== "confirmed") throw new HttpError(409, "Only confirmed bookings can be marked");
    db().prepare("UPDATE bookings SET status = ?, updated_at = ? WHERE id = ? AND assistant_id = ?").run(body.action, now(), b.id, id);
  }
  return json({ booking: getBooking(id, b.id) });
});
