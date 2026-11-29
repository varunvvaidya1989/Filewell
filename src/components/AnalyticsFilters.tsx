"use client";
import { useRouter } from "next/navigation";
import { cx } from "./ui";

export function AnalyticsFilters({ period, assistantId, assistants }: { period: string; assistantId: string; assistants: { id: string; name: string }[] }) {
  const router = useRouter();
  const go = (p: string, a: string) => router.push(`/app/analytics?period=${p}${a ? `&a=${a}` : ""}`);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <select
        value={assistantId}
        onChange={(e) => go(period, e.target.value)}
        className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm shadow-sm"
        aria-label="Assistant"
      >
        <option value="">All assistants</option>
        {assistants.map((a) => (
          <option key={a.id} value={a.id}>{a.name}</option>
        ))}
      </select>
      <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 shadow-sm" role="group" aria-label="Period">
        {(["7d", "30d", "90d"] as const).map((p) => (
          <button
            key={p}
            onClick={() => go(p, assistantId)}
            className={cx("rounded-md px-3 py-1.5 text-sm font-medium", p === period ? "bg-slate-900 text-white" : "text-slate-600 hover:text-slate-900")}
          >
            {p === "7d" ? "7 days" : p === "30d" ? "30 days" : "90 days"}
          </button>
        ))}
      </div>
    </div>
  );
}
