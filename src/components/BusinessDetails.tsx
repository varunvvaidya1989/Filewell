"use client";
import { useState } from "react";
import { Building2, Check } from "lucide-react";
import { api } from "@/lib/client";
import { BUSINESS_LIMITS, type BusinessField, type BusinessProfile } from "@/lib/business";
import { Button, Card, Input, Label, Textarea } from "./ui";

/** Company details for the app's About screen; the assistant also uses them to answer contact questions. */
export function BusinessDetails({ assistantId, initial, characterName }: { assistantId: string; initial: BusinessProfile; characterName: string }) {
  const [f, setF] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");
  const set = (k: BusinessField, v: string) => {
    setF((s) => ({ ...s, [k]: v }));
    setSaved(false);
  };
  const field = (k: BusinessField, label: string, props: { placeholder?: string; hint?: string; type?: string; inputMode?: "tel" | "email" | "url" } = {}) => (
    <label className="block">
      <Label hint={props.hint}>{label}</Label>
      <Input
        value={f[k]}
        onChange={(e) => set(k, e.target.value)}
        maxLength={BUSINESS_LIMITS[k]}
        placeholder={props.placeholder}
        type={props.type || "text"}
        inputMode={props.inputMode}
        autoComplete="off"
      />
    </label>
  );

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api(`/api/assistants/${assistantId}/business`, { method: "PUT", json: f });
      setSaved(true);
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(false);
  }

  return (
    <Card className="p-5">
      <form onSubmit={save} className="space-y-4">
        <div>
          <h2 className="font-semibold flex items-center gap-2">
            <Building2 size={17} aria-hidden /> Business details
          </h2>
          <p className="text-sm text-slate-600 mt-0.5">
            Shown on the About screen of the share-link app and website chat. {characterName} also uses them to answer questions like
            “what’s your number?” or “where are you?”.
          </p>
        </div>
        <label className="block">
          <Label hint="One or two sentences about the business.">About</Label>
          <Textarea rows={3} value={f.about} onChange={(e) => set("about", e.target.value)} maxLength={BUSINESS_LIMITS.about} placeholder="Family dental clinic in Koramangala since 2009. Cleanings, braces, implants and whitening." />
        </label>
        <div className="grid sm:grid-cols-2 gap-4">
          {field("phone", "Phone", { placeholder: "+91 80 4123 4567", type: "tel", inputMode: "tel" })}
          {field("email", "Email", { placeholder: "hello@bloomdental.in", type: "email", inputMode: "email" })}
          {field("website", "Website", { placeholder: "bloomdental.in", inputMode: "url" })}
          {field("maps_url", "Google Maps link", { placeholder: "https://maps.app.goo.gl/…", hint: "Optional. Without it, Directions searches the address.", inputMode: "url" })}
        </div>
        <div className="grid sm:grid-cols-2 gap-4">
          <label className="block">
            <Label>Address</Label>
            <Textarea rows={3} value={f.address} onChange={(e) => set("address", e.target.value)} maxLength={BUSINESS_LIMITS.address} placeholder={"12, 5th Cross, Koramangala 4th Block\nBengaluru 560034"} />
          </label>
          <label className="block">
            <Label>Opening hours</Label>
            <Textarea rows={3} value={f.hours} onChange={(e) => set("hours", e.target.value)} maxLength={BUSINESS_LIMITS.hours} placeholder={"Mon–Sat: 9am–7pm\nSun: closed"} />
          </label>
        </div>
        <div className="flex items-center gap-3 flex-wrap">
          <Button type="submit" disabled={busy}>{busy ? "Saving…" : "Save business details"}</Button>
          {saved && (
            <span className="text-sm text-emerald-700 flex items-center gap-1">
              <Check size={15} aria-hidden /> Saved
            </span>
          )}
          {error && <span className="text-sm text-red-600">{error}</span>}
        </div>
      </form>
    </Card>
  );
}
