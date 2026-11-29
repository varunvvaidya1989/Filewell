"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check } from "lucide-react";
import { api } from "@/lib/client";
import { Button, Input, Label } from "./ui";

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

export function BillingDetails({ name, gstin }: { name: string; gstin: string }) {
  const [f, setF] = useState({ billing_name: name, gstin });
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    try {
      await api("/api/billing/details", { method: "PATCH", json: f });
      setSaved(true);
    } catch (err) {
      setError((err as Error).message);
    }
  }
  return (
    <form onSubmit={save} className="space-y-3">
      <div className="grid sm:grid-cols-2 gap-3">
        <label className="block">
          <Label hint="Shown on your GST invoice.">Business / legal name</Label>
          <Input value={f.billing_name} onChange={(e) => { setF({ ...f, billing_name: e.target.value }); setSaved(false); }} maxLength={120} />
        </label>
        <label className="block">
          <Label hint="Optional, to claim input tax credit.">GSTIN</Label>
          <Input
            value={f.gstin}
            onChange={(e) => { setF({ ...f, gstin: e.target.value.toUpperCase() }); setSaved(false); }}
            placeholder="27ABCDE1234F1Z5"
            maxLength={15}
            className="font-mono uppercase"
          />
        </label>
      </div>
      <div className="flex items-center gap-3">
        <Button type="submit" variant="secondary">Save billing details</Button>
        {saved && <span className="text-sm text-emerald-600 flex items-center gap-1"><Check size={15} /> Saved</span>}
        {error && <span className="text-sm text-red-600">{error}</span>}
      </div>
    </form>
  );
}
