"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Lock } from "lucide-react";
import { api } from "@/lib/client";
import { Badge, Button, Card, Input, Label, Textarea } from "./ui";
import type { Assistant } from "@/lib/db";

export function AssistantSettings({ assistant, canWhiteLabel, prompts }: { assistant: Assistant; canWhiteLabel: boolean; prompts: { id: string; title: string; content: string }[] }) {
  const router = useRouter();
  const [f, setF] = useState({
    name: assistant.name,
    system_prompt: assistant.system_prompt,
    welcome_message: assistant.welcome_message,
    brand_name: assistant.brand_name,
    brand_color: assistant.brand_color,
    logo_url: assistant.logo_url,
    hide_branding: !!assistant.hide_branding,
  });
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => {
    setF((s) => ({ ...s, [k]: v }));
    setSaved(false);
  };

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError("");
    try {
      await api(`/api/assistants/${assistant.id}`, { method: "PATCH", json: f });
      setSaved(true);
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
    }
    setSaving(false);
  }

  async function remove() {
    if (!confirm(`Delete "${assistant.name}" and its entire knowledge base and conversation history? This cannot be undone.`)) return;
    await api(`/api/assistants/${assistant.id}`, { method: "DELETE" });
    router.push("/app");
    router.refresh();
  }

  return (
    <form onSubmit={save} className="p-4 sm:p-8 max-w-6xl w-full mx-auto grid lg:grid-cols-[1fr_340px] gap-6 items-start">
      <div className="space-y-6">
        <Card className="p-5 space-y-4">
          <h2 className="font-semibold">Persona</h2>
          <label className="block">
            <Label>Assistant name</Label>
            <Input value={f.name} onChange={(e) => set("name", e.target.value)} required maxLength={80} />
          </label>
          <label className="block">
            <div className="flex items-end justify-between gap-2">
              <Label hint="Instructions Claude follows in every conversation: tone, scope, escalation rules, what to never say.">System prompt</Label>
              {prompts.length > 0 && (
                <select
                  className="mb-1.5 text-xs border border-slate-200 rounded-md px-2 py-1 bg-white text-slate-600"
                  value=""
                  onChange={(e) => {
                    const p = prompts.find((x) => x.id === e.target.value);
                    if (p) set("system_prompt", p.content);
                  }}
                >
                  <option value="">Load saved prompt…</option>
                  {prompts.map((p) => (
                    <option key={p.id} value={p.id}>{p.title}</option>
                  ))}
                </select>
              )}
            </div>
            <Textarea rows={10} value={f.system_prompt} onChange={(e) => set("system_prompt", e.target.value)} required className="font-mono text-[13px]" />
          </label>
          <label className="block">
            <Label hint="First message visitors see in the widget. Markdown supported.">Welcome message</Label>
            <Textarea rows={2} value={f.welcome_message} onChange={(e) => set("welcome_message", e.target.value)} maxLength={500} />
          </label>
        </Card>

        <Card className="p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold">Branding</h2>
            {!canWhiteLabel && <Badge tone="amber">White-label on Agency plan</Badge>}
          </div>
          <div className="grid sm:grid-cols-2 gap-4">
            <label className="block">
              <Label hint="Shown in the widget header.">Display name</Label>
              <Input value={f.brand_name} onChange={(e) => set("brand_name", e.target.value)} maxLength={80} placeholder={f.name} />
            </label>
            <label className="block">
              <Label hint="Buttons, header and chat bubbles.">Brand color</Label>
              <div className="flex gap-2">
                <input type="color" value={f.brand_color} onChange={(e) => set("brand_color", e.target.value)} className="h-[38px] w-12 rounded-lg border border-slate-200 p-1 bg-white" />
                <Input value={f.brand_color} onChange={(e) => set("brand_color", e.target.value)} pattern="#[0-9a-fA-F]{6}" />
              </div>
            </label>
          </div>
          <label className="block">
            <Label hint="Square image URL (PNG/SVG).">Logo URL</Label>
            <Input type="url" value={f.logo_url} onChange={(e) => set("logo_url", e.target.value)} placeholder="https://…/logo.png" />
          </label>
          <label className={`flex items-center gap-3 ${canWhiteLabel ? "" : "opacity-60"}`}>
            <input type="checkbox" disabled={!canWhiteLabel} checked={f.hide_branding} onChange={(e) => set("hide_branding", e.target.checked)} className="h-4 w-4 accent-brand-600" />
            <span className="text-sm">Remove “Powered by Filewell” from the widget</span>
            {!canWhiteLabel && <Lock size={14} className="text-slate-400" />}
          </label>
        </Card>

        <div className="flex items-center gap-3">
          <Button type="submit" disabled={saving}>{saving ? "Saving…" : "Save changes"}</Button>
          {saved && <span className="text-sm text-emerald-600 flex items-center gap-1"><Check size={15} /> Saved</span>}
          {error && <span className="text-sm text-red-600">{error}</span>}
        </div>

        <Card className="p-5 border-red-200">
          <h2 className="font-semibold text-red-700">Danger zone</h2>
          <p className="text-sm text-slate-500 mt-1">Deletes this assistant, its knowledge base and all conversations.</p>
          <Button type="button" variant="danger" className="mt-3" onClick={remove}>Delete assistant</Button>
        </Card>
      </div>

      <div className="lg:sticky lg:top-6">
        <p className="text-xs font-medium text-slate-500 mb-2 uppercase tracking-wide">Widget preview</p>
        <div className="rounded-2xl border border-slate-200 bg-white shadow-lg overflow-hidden">
          <div className="flex items-center gap-3 px-4 py-3 text-white" style={{ background: f.brand_color }}>
            {f.logo_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={f.logo_url} alt="" className="h-8 w-8 rounded-full object-cover bg-white" />
            ) : (
              <div className="h-8 w-8 rounded-full bg-white/20 flex items-center justify-center text-sm font-semibold">{(f.brand_name || f.name)[0]?.toUpperCase()}</div>
            )}
            <div className="text-sm font-semibold truncate">{f.brand_name || f.name}</div>
          </div>
          <div className="p-4 space-y-3 text-sm min-h-48">
            <div className="rounded-2xl rounded-bl-md px-3.5 py-2 bg-slate-50 border border-slate-200 max-w-[90%]">{f.welcome_message || "Hi! How can I help?"}</div>
            <div className="flex justify-end">
              <div className="rounded-2xl rounded-br-md px-3.5 py-2 text-white max-w-[80%]" style={{ background: f.brand_color }}>What are your opening hours?</div>
            </div>
          </div>
          <div className="border-t border-slate-200 p-3">
            <div className="rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-400">Ask a question…</div>
            {!f.hide_branding && <p className="text-[10px] text-center text-slate-400 mt-2">Powered by Filewell</p>}
          </div>
        </div>
      </div>
    </form>
  );
}
