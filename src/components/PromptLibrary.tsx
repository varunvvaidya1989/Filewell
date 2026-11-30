"use client";
import { useState } from "react";
import { Pencil, Plus, Sparkles, Trash2 } from "lucide-react";
import { api } from "@/lib/client";
import type { SavedPrompt } from "@/lib/db";
import { Button, Card, EmptyState, Input, Label, PageHeader, Textarea } from "./ui";

const STARTERS = [
  { title: "Summarize for a client", content: "Summarize the key points from our knowledge base about this topic in 5 bullet points a non-technical client would understand:" },
  { title: "Draft a support reply", content: "Draft a friendly, concise reply to this customer email using our policies. Cite sources:\n\n" },
  { title: "Find knowledge gaps", content: "List 10 questions customers are likely to ask that our knowledge base does NOT answer well yet." },
];

export function PromptLibrary({ initial }: { initial: SavedPrompt[] }) {
  const [prompts, setPrompts] = useState(initial);
  const [editing, setEditing] = useState<{ id?: string; title: string; content: string } | null>(null);
  const [error, setError] = useState("");

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!editing) return;
    setError("");
    try {
      if (editing.id) {
        await api(`/api/prompts/${editing.id}`, { method: "PATCH", json: editing });
        setPrompts((ps) => ps.map((p) => (p.id === editing.id ? { ...p, ...editing } as SavedPrompt : p)));
      } else {
        const { prompt } = await api<{ prompt: SavedPrompt }>("/api/prompts", { method: "POST", json: editing });
        setPrompts((ps) => [prompt, ...ps]);
      }
      setEditing(null);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function remove(p: SavedPrompt) {
    if (!confirm(`Delete "${p.title}"?`)) return;
    await api(`/api/prompts/${p.id}`, { method: "DELETE" });
    setPrompts((ps) => ps.filter((x) => x.id !== p.id));
  }

  return (
    <div className="p-4 sm:p-8 max-w-5xl mx-auto">
      <PageHeader
        title="Saved prompts"
        description="Reusable prompts you can insert into any chat, or load as an assistant's system prompt."
        actions={<Button onClick={() => setEditing({ title: "", content: "" })}><Plus size={16} /> New prompt</Button>}
      />
      {prompts.length === 0 ? (
        <EmptyState icon={<Sparkles size={30} />} title="No saved prompts yet">
          <p>Start from a template:</p>
          <div className="mt-3 flex flex-wrap justify-center gap-2">
            {STARTERS.map((s) => (
              <Button key={s.title} variant="secondary" onClick={() => setEditing(s)}>{s.title}</Button>
            ))}
          </div>
        </EmptyState>
      ) : (
        <div className="grid md:grid-cols-2 gap-4">
          {prompts.map((p) => (
            <Card key={p.id} className="p-5 flex flex-col">
              <div className="flex items-start justify-between gap-2">
                <h2 className="font-semibold">{p.title}</h2>
                <div className="flex shrink-0">
                  <button onClick={() => setEditing(p)} className="h-11 w-11 sm:h-8 sm:w-8 flex items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-800" aria-label={`Edit ${p.title}`}><Pencil size={15} /></button>
                  <button onClick={() => remove(p)} className="h-11 w-11 sm:h-8 sm:w-8 flex items-center justify-center rounded-md text-slate-500 hover:bg-red-50 hover:text-red-600" aria-label={`Delete ${p.title}`}><Trash2 size={15} /></button>
                </div>
              </div>
              <p className="text-sm text-slate-600 mt-2 whitespace-pre-wrap line-clamp-5">{p.content}</p>
            </Card>
          ))}
        </div>
      )}

      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-slate-900/40" onClick={() => setEditing(null)} />
          <form onSubmit={save} className="relative w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl space-y-4">
            <h2 className="text-lg font-semibold">{editing.id ? "Edit prompt" : "New prompt"}</h2>
            <label className="block">
              <Label>Title</Label>
              <Input autoFocus required value={editing.title} onChange={(e) => setEditing({ ...editing, title: e.target.value })} />
            </label>
            <label className="block">
              <Label>Prompt</Label>
              <Textarea required rows={8} value={editing.content} onChange={(e) => setEditing({ ...editing, content: e.target.value })} />
            </label>
            {error && <p className="text-sm text-red-600">{error}</p>}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="secondary" onClick={() => setEditing(null)}>Cancel</Button>
              <Button type="submit">Save prompt</Button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
