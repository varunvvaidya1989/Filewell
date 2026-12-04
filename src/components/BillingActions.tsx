"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/client";
import { Button } from "./ui";

export function CancelSubscription({ periodEnd }: { periodEnd: string | null }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function cancel() {
    if (!confirm(`Cancel your subscription? You keep your plan${periodEnd ? ` until ${periodEnd}` : " until the end of this billing period"}, then move to Free.`)) return;
    setBusy(true);
    setError("");
    try {
      await api("/api/billing/cancel", { method: "POST" });
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
  }
  return (
    <div>
      <Button variant="danger" onClick={cancel} disabled={busy}>{busy ? "Cancelling…" : "Cancel subscription"}</Button>
      {error && <p className="text-sm text-red-600 mt-2">{error}</p>}
    </div>
  );
}
