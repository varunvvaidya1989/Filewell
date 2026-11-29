"use client";
import { useState } from "react";
import { api } from "@/lib/client";
import { Button } from "./ui";

export function BillingActions({ plan, hasCustomer, configured }: { plan: string; hasCustomer: boolean; configured: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function go(path: string) {
    setBusy(true);
    setError("");
    try {
      const { url } = await api<{ url: string }>(path, { method: "POST" });
      window.location.href = url;
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <div>
      <div className="flex flex-wrap gap-2">
        {plan !== "pro" && (
          <Button onClick={() => go("/api/stripe/checkout")} disabled={busy || !configured}>
            {busy ? "Redirecting…" : "Upgrade to Agency"}
          </Button>
        )}
        {hasCustomer && (
          <Button variant="secondary" onClick={() => go("/api/stripe/portal")} disabled={busy}>
            Manage billing
          </Button>
        )}
      </div>
      {!configured && plan !== "pro" && (
        <p className="text-xs text-amber-700 mt-2">Stripe isn&apos;t configured. Set STRIPE_SECRET_KEY and STRIPE_PRICE_ID (see README).</p>
      )}
      {error && <p className="text-sm text-red-600 mt-2">{error}</p>}
    </div>
  );
}
