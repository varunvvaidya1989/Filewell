"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, CreditCard, LifeBuoy, Lightbulb, ShieldAlert, Star } from "lucide-react";
import { api } from "@/lib/client";
import { CATEGORIES, GRIEVANCE_DAYS, GRIEVANCE_OFFICER_EMAIL, STATUSES, type Category, type Status } from "@/lib/support";
import { Button, Input, Textarea, cx } from "./ui";

const ICONS: Record<Category, typeof LifeBuoy> = { question: LifeBuoy, billing: CreditCard, feedback: Lightbulb, grievance: ShieldAlert };
const selectCls =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 min-h-11 sm:min-h-9 text-base sm:text-sm text-slate-900 shadow-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-100";

const PLACEHOLDERS: Record<Category, { subject: string; message: string }> = {
  question: { subject: "WhatsApp replies stopped this morning", message: "What happened, what you expected, and the steps to see it. Include any error message you saw." },
  billing: { subject: "GST invoice for November", message: "Tell us what you need help with. Include the payment date or Razorpay payment ID if you have it." },
  feedback: { subject: "Idea: weekly summary email for clients", message: "What would make HelpHai better for you and your clients?" },
  grievance: { subject: "Complaint about…", message: "Describe the issue, when it happened, and the outcome you're asking for." },
};

/** "New request" form: what it's about, a subject and message, optionally which assistant. */
export function NewRequestForm({ assistants, initialCategory }: { assistants: { id: string; name: string }[]; initialCategory?: Category }) {
  const router = useRouter();
  const [f, setF] = useState({ category: initialCategory ?? ("" as Category | ""), subject: "", message: "", assistant_id: "", rating: null as number | null });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((s) => ({ ...s, [k]: v }));
  const cat = f.category || "question";

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!f.category) return setError("Choose what this is about");
    setBusy(true);
    setError("");
    try {
      const { ticket } = await api<{ ticket: { id: string } }>("/api/support", { method: "POST", json: f });
      router.push(`/app/support/${ticket.id}`);
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-5" noValidate>
      <div>
        <span className="block text-sm font-medium text-slate-800 mb-1.5">What is this about?</span>
        <div role="radiogroup" aria-label="Request type" className="grid sm:grid-cols-2 lg:grid-cols-4 gap-2">
          {(Object.keys(CATEGORIES) as Category[]).map((c) => {
            const Icon = ICONS[c];
            const active = f.category === c;
            return (
              <button
                key={c}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => set("category", c)}
                className={cx(
                  "flex flex-col items-start justify-start h-full text-left rounded-xl border p-3 transition-colors duration-200",
                  active ? "border-brand-500 bg-brand-50 ring-1 ring-brand-500" : "border-slate-200 hover:border-slate-300",
                )}
              >
                <Icon size={18} className={active ? "text-brand-600" : "text-slate-400"} aria-hidden />
                <span className="block text-sm font-medium mt-1.5">{CATEGORIES[c].label}</span>
                <span className="block text-xs text-slate-500 mt-0.5">{CATEGORIES[c].hint}</span>
              </button>
            );
          })}
        </div>
      </div>

      {f.category === "grievance" && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <p className="font-medium">How grievances are handled</p>
          <p className="mt-1">
            You get a reference number and acknowledgement as soon as you submit. Our Grievance Officer replies here with a resolution within{" "}
            {GRIEVANCE_DAYS} days. You can also write to {GRIEVANCE_OFFICER_EMAIL}. For a quick question, choose &ldquo;Question or problem&rdquo;
            instead.
          </p>
        </div>
      )}

      {f.category === "feedback" && (
        <div>
          <span className="block text-sm font-medium text-slate-800 mb-1.5">How is HelpHai working for you? <span className="font-normal text-slate-400">(optional)</span></span>
          <div className="flex items-center gap-1" role="radiogroup" aria-label="Rating out of 5">
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                type="button"
                role="radio"
                aria-checked={f.rating === n}
                aria-label={`${n} out of 5`}
                onClick={() => set("rating", f.rating === n ? null : n)}
                className="h-11 w-11 sm:h-9 sm:w-9 inline-flex items-center justify-center rounded-md hover:bg-slate-100"
              >
                <Star size={22} className={f.rating && n <= f.rating ? "fill-amber-400 text-amber-400" : "text-slate-300"} aria-hidden />
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="grid sm:grid-cols-[1fr_260px] gap-4 items-start">
        <label className="block">
          <span className="block text-sm font-medium text-slate-800 mb-1.5">Subject</span>
          <Input value={f.subject} onChange={(e) => set("subject", e.target.value)} placeholder={PLACEHOLDERS[cat].subject} maxLength={120} />
        </label>
        <label className="block">
          <span className="block text-sm font-medium text-slate-800 mb-1.5">
            Assistant <span className="font-normal text-slate-400">(optional)</span>
          </span>
          <select value={f.assistant_id} onChange={(e) => set("assistant_id", e.target.value)} className={selectCls}>
            <option value="">Not about one assistant</option>
            {assistants.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="block">
        <span className="block text-sm font-medium text-slate-800 mb-1.5">Message</span>
        <Textarea rows={7} value={f.message} onChange={(e) => set("message", e.target.value)} placeholder={PLACEHOLDERS[cat].message} maxLength={5000} />
        <span className="block text-xs text-slate-500 mt-1">Don&rsquo;t include passwords, API keys or card details.</span>
      </label>
      <div className="flex items-center gap-3 flex-wrap">
        <Button type="submit" disabled={busy}>
          {busy ? "Sending…" : f.category === "grievance" ? "Register grievance" : f.category === "feedback" ? "Send feedback" : "Send request"}
        </Button>
        {error && <span className="text-sm text-red-600" role="alert">{error}</span>}
      </div>
    </form>
  );
}

/** The reply box under a request. Staff also get a status choice; customers can mark it resolved. */
export function ReplyBox({ ticketId, status, staff }: { ticketId: string; status: Status; staff: boolean }) {
  const router = useRouter();
  const [body, setBody] = useState("");
  const [next, setNext] = useState<Status>(status === "resolved" ? "resolved" : "answered");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!body.trim()) return setError("Write a reply");
    setBusy(true);
    setError("");
    try {
      await api(`/api/support/${ticketId}/replies`, { method: "POST", json: staff ? { body, status: next } : { body } });
      setBody("");
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(false);
  }

  async function changeStatus(s: Status) {
    setBusy(true);
    setError("");
    try {
      await api(`/api/support/${ticketId}`, { method: "PATCH", json: { status: s } });
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(false);
  }

  return (
    <form onSubmit={send} className="space-y-3">
      <Textarea
        rows={4}
        value={body}
        onChange={(e) => setBody(e.target.value)}
        placeholder={staff ? "Reply to the customer…" : status === "resolved" ? "Still need help? Reply to reopen this request." : "Add a reply…"}
        maxLength={5000}
        aria-label="Reply"
      />
      <div className="flex items-center gap-3 flex-wrap">
        <Button type="submit" disabled={busy}>
          {busy ? "Sending…" : !staff && status === "resolved" ? "Reply and reopen" : "Send reply"}
        </Button>
        {staff ? (
          <label className="flex items-center gap-2 text-sm text-slate-600">
            then mark as
            <select value={next} onChange={(e) => setNext(e.target.value as Status)} className={cx(selectCls, "w-auto")}>
              {(Object.keys(STATUSES) as Status[]).map((s) => (
                <option key={s} value={s}>
                  {STATUSES[s].staffLabel}
                </option>
              ))}
            </select>
          </label>
        ) : (
          status !== "resolved" && (
            <Button type="button" variant="secondary" onClick={() => changeStatus("resolved")} disabled={busy}>
              <CheckCircle2 size={16} aria-hidden /> Mark as resolved
            </Button>
          )
        )}
        {error && <span className="text-sm text-red-600" role="alert">{error}</span>}
      </div>
    </form>
  );
}
