"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/client";

/** The team cancels a booking, or marks it done or a no-show. */
export function BookingActions({ assistantId, bookingId }: { assistantId: string; bookingId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function act(action: "cancel" | "completed" | "no_show") {
    if (action === "cancel" && !window.confirm("Cancel this booking? It's removed from the calendar. Let the customer know yourself.")) return;
    setBusy(true);
    setError("");
    try {
      await api(`/api/assistants/${assistantId}/bookings`, { method: "PATCH", json: { bookingId, action } });
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
  }
  return (
    <div className="flex flex-col items-start gap-1">
      <select
        aria-label="Booking action"
        disabled={busy}
        value=""
        onChange={(e) => e.target.value && act(e.target.value as "cancel" | "completed" | "no_show")}
        className="rounded-md border border-slate-300 bg-white px-2 min-h-11 sm:min-h-8 text-sm"
      >
        <option value="">Update…</option>
        <option value="completed">Mark done</option>
        <option value="no_show">Mark no-show</option>
        <option value="cancel">Cancel booking</option>
      </select>
      {error && <span role="alert" className="text-xs text-red-600">{error}</span>}
    </div>
  );
}
