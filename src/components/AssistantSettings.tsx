"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Dices, Lock, Shuffle } from "lucide-react";
import { textOn } from "@/lib/color";
import { PERSONALITIES, avatarDataUri, pickCharacterName, randomSeed, type PersonalityId } from "@/lib/character";
import { api } from "@/lib/client";
import { Badge, Button, Card, Input, Label, Textarea } from "./ui";
import type { Assistant } from "@/lib/db";

export function AssistantSettings({
  assistant,
  canWhiteLabel,
  prompts,
  takenNames,
}: {
  assistant: Assistant;
  canWhiteLabel: boolean;
  prompts: { id: string; title: string; content: string }[];
  takenNames: string[];
}) {
  const router = useRouter();
  const [f, setF] = useState({
    name: assistant.name,
    system_prompt: assistant.system_prompt,
    welcome_message: assistant.welcome_message,
    brand_name: assistant.brand_name,
    brand_color: assistant.brand_color,
    logo_url: assistant.logo_url,
    hide_branding: !!assistant.hide_branding,
    character_name: assistant.character_name,
    character_role: assistant.character_role,
    personality: assistant.personality,
    avatar_seed: assistant.avatar_seed,
  });
  const avatar = f.logo_url || avatarDataUri(f.avatar_seed, f.brand_color);
  const nameTaken = takenNames.some((n) => n.toLowerCase() === f.character_name.trim().toLowerCase());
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
        <Card className="p-5">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold">Character</h2>
            <span className="text-xs text-slate-500">The face and name visitors chat with</span>
          </div>
          <div className="mt-4 flex flex-col sm:flex-row gap-6">
            <div className="flex flex-col items-center gap-2 shrink-0">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={avatar} alt="" className="h-28 w-28 rounded-full bg-white ring-4 ring-slate-100 object-cover" />
              <Button type="button" variant="secondary" className="text-xs px-2.5 py-1.5" disabled={!!f.logo_url} onClick={() => set("avatar_seed", randomSeed())}>
                <Shuffle size={13} /> New look
              </Button>
            </div>
            <div className="flex-1 space-y-4">
              <div className="grid sm:grid-cols-2 gap-4">
                <label className="block">
                  <Label hint="Unique across your assistants.">Character name</Label>
                  <div className="flex gap-2">
                    <Input value={f.character_name} onChange={(e) => set("character_name", e.target.value)} required maxLength={40} />
                    <button
                      type="button"
                      title="Suggest a unique name"
                      aria-label="Suggest a unique name"
                      onClick={() => set("character_name", pickCharacterName([...takenNames, f.character_name]))}
                      className="shrink-0 rounded-lg border border-slate-300 min-w-11 sm:min-w-9 flex items-center justify-center text-slate-600 hover:bg-slate-50"
                    >
                      <Dices size={16} />
                    </button>
                  </div>
                  {nameTaken && <p className="text-xs text-red-600 mt-1">Another assistant already uses this name.</p>}
                </label>
                <label className="block">
                  <Label hint="e.g. front-desk assistant, membership guide">Role</Label>
                  <Input value={f.character_role} onChange={(e) => set("character_role", e.target.value)} maxLength={60} />
                </label>
              </div>
              <div>
                <Label hint="Shapes the tone of every reply.">Personality</Label>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {(Object.keys(PERSONALITIES) as PersonalityId[]).map((id) => (
                    <button
                      type="button"
                      key={id}
                      onClick={() => set("personality", id)}
                      className={`text-left rounded-lg border px-3 py-2 transition ${
                        f.personality === id ? "border-brand-600 bg-brand-50 ring-1 ring-brand-600 [&_.text-slate-500]:text-slate-700" : "border-slate-200 hover:border-slate-300"
                      }`}
                    >
                      <div className="text-sm font-medium">{PERSONALITIES[id].label}</div>
                      <div className="text-xs text-slate-500">{PERSONALITIES[id].blurb}</div>
                    </button>
                  ))}
                </div>
              </div>
              <label className="block">
                <Label hint="Optional: use your own image (square PNG/SVG URL) instead of the generated portrait.">Custom avatar image</Label>
                <Input type="url" value={f.logo_url} onChange={(e) => set("logo_url", e.target.value)} placeholder="https://…/avatar.png" />
              </label>
            </div>
          </div>
        </Card>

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
                  className="mb-1.5 text-base sm:text-xs border border-slate-300 rounded-md px-2 min-h-11 sm:min-h-7 bg-white text-slate-700"
                  aria-label="Load saved prompt"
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
            <Textarea rows={10} value={f.system_prompt} onChange={(e) => set("system_prompt", e.target.value)} required className="font-mono text-base sm:text-[13px]" />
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
              <Label hint="Business name shown under the character.">Brand name</Label>
              <Input value={f.brand_name} onChange={(e) => set("brand_name", e.target.value)} maxLength={80} placeholder={f.name} />
            </label>
            <label className="block">
              <Label hint="Buttons, header and chat bubbles.">Brand color</Label>
              <div className="flex gap-2">
                <input type="color" value={f.brand_color} onChange={(e) => set("brand_color", e.target.value)} className="h-11 sm:h-9 w-12 rounded-lg border border-slate-300 p-1 bg-white"
                  aria-label="Pick brand colour" />
                <Input value={f.brand_color} onChange={(e) => set("brand_color", e.target.value)} pattern="#[0-9a-fA-F]{6}" />
              </div>
            </label>
          </div>
          <label className={`flex items-center gap-3 min-h-11 ${canWhiteLabel ? "" : "opacity-60"}`}>
            <input type="checkbox" disabled={!canWhiteLabel} checked={f.hide_branding} onChange={(e) => set("hide_branding", e.target.checked)} className="h-5 w-5 accent-brand-600" />
            <span className="text-sm">Remove “Powered by Filewell” from the widget (the “AI assistant” label always stays)</span>
            {!canWhiteLabel && <Lock size={14} className="text-slate-500" />}
          </label>
        </Card>

        <div className="flex items-center gap-3">
          <Button type="submit" disabled={saving || nameTaken}>{saving ? "Saving…" : "Save changes"}</Button>
          {saved && <span className="text-sm text-emerald-700 flex items-center gap-1"><Check size={15} /> Saved</span>}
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
          <div className="flex items-center gap-3 px-4 py-3" style={{ background: f.brand_color, color: textOn(f.brand_color) }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={avatar} alt="" className="h-9 w-9 rounded-full object-cover bg-white ring-2 ring-white/40" />
            <div className="min-w-0">
              <div className="text-sm font-semibold truncate">
                {f.character_name || "Your character"} <span className="ml-1 rounded px-1 text-xs font-semibold ring-1 ring-current/40">AI</span>
              </div>
              <div className="text-xs truncate">{f.brand_name || f.name}</div>
            </div>
          </div>
          <div className="p-4 space-y-3 text-sm min-h-48">
            <div className="flex items-end gap-2">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={avatar} alt="" className="h-7 w-7 rounded-full shrink-0" />
              <div className="rounded-2xl rounded-bl-md px-3.5 py-2 bg-slate-50 border border-slate-200 max-w-[85%]">{f.welcome_message || "Hi! How can I help?"}</div>
            </div>
            <div className="flex justify-end">
              <div className="rounded-2xl rounded-br-md px-3.5 py-2 max-w-[80%]" style={{ background: f.brand_color, color: textOn(f.brand_color) }}>What are your opening hours?</div>
            </div>
          </div>
          <div className="border-t border-slate-200 p-3">
            <div className="rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-500">Message {f.character_name || "us"}…</div>
            <p className="text-xs text-center text-slate-500 mt-2">{f.hide_branding ? "AI assistant" : "AI assistant · Powered by Filewell"}</p>
          </div>
        </div>
      </div>
    </form>
  );
}
