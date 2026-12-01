"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/client";

const LABELS = { new: "New", contacted: "Contacted", closed: "Closed" } as const;
type Status = keyof typeof LABELS;

export function LeadStatus({ assistantId, leadId, status, canEdit }: { assistantId: string; leadId: string; status: Status; canEdit: boolean }) {
  const router = useRouter();
  const [value, setValue] = useState<Status>(status);
  const [error, setError] = useState(false);
  if (!canEdit) return <span className="text-sm">{LABELS[value]}</span>;
  return (
    <select
      aria-label="Lead status"
      value={value}
      onChange={async (e) => {
        const next = e.target.value as Status;
        const prev = value;
        setValue(next);
        setError(false);
        try {
          await api(`/api/assistants/${assistantId}/leads`, { method: "PATCH", json: { leadId, status: next } });
          router.refresh();
        } catch {
          setValue(prev);
          setError(true);
        }
      }}
      className={`rounded-md border bg-white px-2 min-h-11 sm:min-h-8 text-sm ${error ? "border-red-400" : "border-slate-300"}`}
    >
      {(Object.keys(LABELS) as Status[]).map((s) => (
        <option key={s} value={s}>
          {LABELS[s]}
        </option>
      ))}
    </select>
  );
}
