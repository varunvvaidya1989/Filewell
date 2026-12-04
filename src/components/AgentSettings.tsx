"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Bot, Lock } from "lucide-react";
import { api } from "@/lib/client";
import { CONSENT_MAX, DEFAULT_CONSENT, PLAYBOOK_MAX, PLAYBOOK_TEMPLATES, PLAYBOOK_TEMPLATE_IDS, type PlaybookTemplate } from "@/lib/playbook";
import { Badge, Button, Card, Label, Textarea } from "./ui";
import type { Assistant } from "@/lib/db";

/** Agentic mode: tools, the playbook and the privacy notice (docs/design/agentic-assistant.md). */
export function AgentSettings({ assistant, canAgentic, canAdvanced }: { assistant: Assistant; canAgentic: boolean; canAdvanced: boolean }) {
  const router = useRouter();
  const [f, setF] = useState({
    mode: assistant.mode || "rag",
    agent_model: assistant.agent_model || "standard",
    playbook: assistant.playbook || "",
    playbook_template: assistant.playbook_template as PlaybookTemplate | null,
    consent_text: assistant.consent_text || "",
  });
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => {
    setF((s) => ({ ...s, [k]: v }));
    setSaved(false);
  };
  const agentic = f.mode === "agentic";

  function useTemplate(id: PlaybookTemplate) {
    if (f.playbook.trim() && !window.confirm("Replace the current playbook with this template?")) return;
    setF((s) => ({ ...s, playbook: PLAYBOOK_TEMPLATES[id].text, playbook_template: id }));
    setSaved(false);
  }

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

  return (
    <form onSubmit={save}>
      <Card className="p-5 space-y-4">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div>
            <h2 className="font-semibold flex items-center gap-2">
              <Bot size={17} /> Actions
            </h2>
            <p className="text-sm text-slate-500 mt-0.5">
              Let the assistant do things for customers, not only answer: take their details for a callback, hand the chat to your team, and book
              appointments (set up in Appointments → Setup). Anything that changes a booking or a record is always shown to the customer to confirm first.
            </p>
          </div>
          {!canAgentic && (
            <Badge tone="amber">
              <Lock size={12} className="inline -mt-0.5" /> Growth or Agency plan
            </Badge>
          )}
        </div>

        <fieldset className="grid sm:grid-cols-2 gap-3" disabled={!canAgentic}>
          <legend className="sr-only">Mode</legend>
          {(
            [
              ["rag", "Answer questions", "Replies from the knowledge base only (today's behaviour)."],
              ["agentic", "Answer and take actions", "Can also capture leads, request a callback and hand off to your team."],
            ] as const
          ).map(([value, title, hint]) => (
            <label
              key={value}
              className={`flex items-start gap-3 rounded-lg border p-3 cursor-pointer ${f.mode === value ? "border-brand-500 bg-brand-50" : "border-slate-200"} ${!canAgentic ? "opacity-60 cursor-not-allowed" : ""}`}
            >
              <input type="radio" name="mode" value={value} checked={f.mode === value} onChange={() => set("mode", value)} className="mt-1 accent-brand-600" />
              <span className="text-sm">
                <span className="font-medium">{title}</span>
                <span className="block text-slate-500 mt-0.5">{hint}</span>
              </span>
            </label>
          ))}
        </fieldset>

        {agentic && (
          <>
            <label className="block max-w-sm">
              <Label hint="Standard suits most businesses. Advanced is slower and uses about twice the monthly AI allowance.">Model</Label>
              <select
                value={f.agent_model}
                onChange={(e) => set("agent_model", e.target.value as "standard" | "advanced")}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 min-h-11 sm:min-h-9 text-base sm:text-sm"
              >
                <option value="standard">Standard</option>
                <option value="advanced" disabled={!canAdvanced}>
                  Advanced{canAdvanced ? "" : " (Agency plan)"}
                </option>
              </select>
            </label>

            <div>
              <div className="flex items-end justify-between gap-3 flex-wrap">
                <Label hint="Plain-language rules: what to ask for, when to take a lead, when to hand over to your team. The assistant follows these over its defaults.">
                  Playbook
                </Label>
                <div className="flex gap-1.5 flex-wrap mb-1.5" role="group" aria-label="Start from a template">
                  {PLAYBOOK_TEMPLATE_IDS.map((id) => (
                    <Button key={id} type="button" variant="secondary" className="!min-h-8 !px-2.5 text-xs" onClick={() => useTemplate(id)}>
                      {PLAYBOOK_TEMPLATES[id].label}
                    </Button>
                  ))}
                </div>
              </div>
              <Textarea
                rows={10}
                maxLength={PLAYBOOK_MAX}
                value={f.playbook}
                onChange={(e) => set("playbook", e.target.value)}
                placeholder="For example: Always ask for the customer's name and phone number. Bridal bookings need a call from the team."
              />
              <p className="text-xs text-slate-500 mt-1">
                {f.playbook.length.toLocaleString("en-IN")} / {PLAYBOOK_MAX.toLocaleString("en-IN")} characters
              </p>
            </div>

            <label className="block">
              <Label hint="Shown to the customer before the assistant asks for personal details for the first time.">Privacy notice</Label>
              <Textarea rows={2} maxLength={CONSENT_MAX} value={f.consent_text} placeholder={DEFAULT_CONSENT} onChange={(e) => set("consent_text", e.target.value)} />
            </label>
          </>
        )}

        <div className="flex items-center gap-3">
          <Button type="submit" disabled={saving || !canAgentic}>
            {saving ? "Saving…" : "Save actions"}
          </Button>
          {saved && <span className="text-sm text-green-700">Saved</span>}
          {error && <span className="text-sm text-red-600">{error}</span>}
        </div>
      </Card>
    </form>
  );
}
