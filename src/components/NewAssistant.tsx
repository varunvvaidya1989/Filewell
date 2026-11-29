"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { api } from "@/lib/client";
import { Button, Input } from "./ui";

export function NewAssistant({ label = "New assistant" }: { label?: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const { assistant } = await api<{ assistant: { id: string } }>("/api/assistants", { method: "POST", json: { name } });
      router.push(`/app/a/${assistant.id}/knowledge`);
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  if (!open)
    return (
      <Button onClick={() => setOpen(true)}>
        <Plus size={16} /> {label}
      </Button>
    );
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-slate-900/40" onClick={() => setOpen(false)} />
      <form onSubmit={create} className="relative w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
        <h2 className="text-lg font-semibold">New assistant</h2>
        <p className="text-sm text-slate-500 mt-1">Usually one per client. You can rename and brand it later.</p>
        <Input autoFocus required className="mt-4" placeholder="e.g. Bloom Dental" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
        {error && <p className="text-sm text-red-600 mt-3">{error}</p>}
        <div className="mt-5 flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
          <Button type="submit" disabled={busy || !name.trim()}>{busy ? "Creating…" : "Create assistant"}</Button>
        </div>
      </form>
    </div>
  );
}
