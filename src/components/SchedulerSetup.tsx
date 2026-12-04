"use client";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, CalendarClock, CalendarPlus, Check, Link2, Plus, Sparkles, Trash2, X } from "lucide-react";
import { api } from "@/lib/client";
import type { schedulerSetup, SetupInput } from "@/lib/scheduler-admin";
import type { DraftDoc } from "@/lib/agent/providers/scheduler/draft";
import { Badge, Button, Card, Input, Label, cx } from "./ui";

type Setup = ReturnType<typeof schedulerSetup>;
type Calendar = { id: string; summary: string; primary: boolean; accessRole: string };

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const STATUS_TONE: Record<string, "green" | "amber" | "red" | "slate"> = { connected: "green", degraded: "amber", needs_review: "amber", needs_reconnect: "red", unreachable: "red", disabled: "slate" };
const STATUS_LABEL: Record<string, string> = {
  connected: "Connected",
  degraded: "Some errors",
  needs_review: "Needs review",
  needs_reconnect: "Sign in again",
  unreachable: "Not responding",
  disabled: "Off",
};

/** The editable form of the setup, as sent to PUT /scheduler. */
function toForm(s: Setup): SetupInput {
  return {
    settings: {
      min_notice_min: s.settings.min_notice_min,
      booking_window_days: s.settings.booking_window_days,
      cancel_window_min: s.settings.cancel_window_min,
      slot_step_min: s.settings.slot_step_min,
      max_active_per_customer: s.settings.max_active_per_customer,
      hold_ttl_min: s.settings.hold_ttl_min,
      include_customer_name: Boolean(s.settings.include_customer_name),
      status: s.settings.status,
    },
    resources: s.resources.map((r) => ({
      key: r.id,
      name: r.name,
      kind: r.kind,
      calendar_source: r.calendar_source,
      connection_id: r.connection_id,
      calendar_id: r.calendar_id,
      public_name: r.public_name,
      active: Boolean(r.active),
      review_note: r.review_note,
    })),
    services: s.services.map((v) => ({
      key: v.id,
      name: v.name,
      aliases: v.aliases,
      duration_min: v.duration_min,
      buffer_before_min: v.buffer_before_min,
      buffer_after_min: v.buffer_after_min,
      price_text: v.price_text,
      bookable_online: Boolean(v.bookable_online),
      active: Boolean(v.active),
      resource_keys: v.resource_ids,
      review_note: v.review_note,
    })),
    hours: s.hours.map((h) => ({ resource_key: h.resource_id, weekday: h.weekday, open: h.open, close: h.close, review_note: h.review_note })),
    exceptions: s.exceptions.map((e) => ({
      resource_key: e.resource_id,
      date_from: e.date_from,
      date_to: e.date_to,
      open: e.open_min == null ? null : `${String(Math.floor(e.open_min / 60)).padStart(2, "0")}:${String(e.open_min % 60).padStart(2, "0")}`,
      close: e.close_min == null ? null : `${String(Math.floor(e.close_min / 60)).padStart(2, "0")}:${String(e.close_min % 60).padStart(2, "0")}`,
      note: e.note,
    })),
  };
}

function ReviewNote({ note, onClear }: { note: string | null | undefined; onClear?: () => void }) {
  if (!note) return null;
  return (
    <div className="mt-1.5 flex items-start gap-2 rounded-md bg-amber-50 px-2.5 py-1.5 text-xs text-amber-800">
      <AlertTriangle size={14} className="mt-px shrink-0" aria-hidden />
      <span className="flex-1">{note}</span>
      {onClear && (
        <button type="button" onClick={onClear} className="font-medium underline underline-offset-2 whitespace-nowrap">
          Mark checked
        </button>
      )}
    </div>
  );
}

const num = (v: string) => (v === "" ? 0 : Math.max(0, Math.round(Number(v)) || 0));

export function SchedulerSetup({ assistantId, initial, canBook, googleReady }: { assistantId: string; initial: Setup; canBook: boolean; googleReady: boolean }) {
  const router = useRouter();
  const [setup, setSetup] = useState(initial);
  const [form, setForm] = useState<SetupInput>(() => toForm(initial));
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [calendars, setCalendars] = useState<Record<string, Calendar[] | "error">>({});
  const [connectLink, setConnectLink] = useState<string | null>(null);
  const [draftPick, setDraftPick] = useState<Record<string, boolean>>({});
  const [draftEdit, setDraftEdit] = useState<DraftDoc | null>(null);

  const edit = (fn: (f: SetupInput) => SetupInput) => {
    setForm((f) => fn(structuredClone(f)));
    setDirty(true);
    setMessage(null);
  };
  const connections = setup.connections;
  const draft = setup.draft as (Setup["draft"] & { draft: DraftDoc }) | null;

  // Calendars of every usable connection, for the staff mapping and the draft.
  useEffect(() => {
    for (const c of connections)
      if (c.status !== "needs_reconnect" && calendars[c.id] === undefined)
        api<{ calendars: Calendar[] }>(`/api/assistants/${assistantId}/scheduler/calendars?connection=${c.id}`)
          .then((r) => setCalendars((m) => ({ ...m, [c.id]: r.calendars })))
          .catch(() => setCalendars((m) => ({ ...m, [c.id]: "error" })));
  }, [assistantId, connections, calendars]);

  // While a draft is being made, check on it every few seconds.
  useEffect(() => {
    if (draft?.status !== "running") return;
    const t = setInterval(async () => {
      const s = await api<Setup>(`/api/assistants/${assistantId}/scheduler`).catch(() => null);
      if (s && s.draft?.status !== "running") {
        setSetup(s);
        clearInterval(t);
      }
    }, 3000);
    return () => clearInterval(t);
  }, [assistantId, draft?.status]);

  useEffect(() => {
    if (draft?.status === "ready") setDraftEdit(structuredClone(draft.draft));
    else setDraftEdit(null);
  }, [draft?.id, draft?.status]); // eslint-disable-line react-hooks/exhaustive-deps

  const allCalendars = useMemo(
    () => connections.flatMap((c) => (Array.isArray(calendars[c.id]) ? (calendars[c.id] as Calendar[]).map((cal) => ({ connection: c, cal })) : [])),
    [connections, calendars],
  );

  async function save(status?: "draft" | "active") {
    setSaving(true);
    setMessage(null);
    const body = status ? { ...form, settings: { ...form.settings, status } } : form;
    try {
      const s = await api<Setup>(`/api/assistants/${assistantId}/scheduler`, { method: "PUT", json: body });
      setSetup(s);
      setForm(toForm(s));
      setDirty(false);
      setMessage({ tone: "ok", text: status === "active" ? "Booking is on." : status === "draft" ? "Booking is off." : "Saved." });
      router.refresh();
    } catch (e) {
      setMessage({ tone: "error", text: (e as Error).message });
    }
    setSaving(false);
  }

  async function startDraft() {
    const picked = allCalendars.filter(({ cal }) => draftPick[cal.id]).map(({ connection, cal }) => ({ connectionId: connection.id, calendarId: cal.id, name: cal.summary.slice(0, 80) }));
    try {
      await api(`/api/assistants/${assistantId}/scheduler/draft`, { method: "POST", json: { calendars: picked } });
      setSetup(await api<Setup>(`/api/assistants/${assistantId}/scheduler`));
    } catch (e) {
      setMessage({ tone: "error", text: (e as Error).message });
    }
  }

  async function applyDraft() {
    if (!draft || !draftEdit) return;
    if (dirty && !window.confirm("Applying the draft replaces your unsaved changes below. Continue?")) return;
    try {
      const s = await api<Setup>(`/api/assistants/${assistantId}/scheduler/draft`, { method: "PUT", json: { draftId: draft.id, draft: draftEdit } });
      setSetup(s);
      setForm(toForm(s));
      setDirty(false);
      setMessage({ tone: "ok", text: "Draft applied and booking turned on. Check the items marked 'please check' below." });
      router.refresh();
    } catch (e) {
      setMessage({ tone: "error", text: (e as Error).message });
    }
  }

  async function discardDraft() {
    if (!draft) return;
    await api(`/api/assistants/${assistantId}/scheduler/draft?draft=${draft.id}`, { method: "DELETE" }).catch(() => {});
    setSetup(await api<Setup>(`/api/assistants/${assistantId}/scheduler`));
  }

  async function disconnect(id: string) {
    if (!window.confirm("Disconnect this Google account? Staff on its calendars stop being bookable until you connect again.")) return;
    try {
      await api(`/api/assistants/${assistantId}/connections?connection=${id}`, { method: "DELETE" });
      setSetup(await api<Setup>(`/api/assistants/${assistantId}/scheduler`));
    } catch (e) {
      setMessage({ tone: "error", text: (e as Error).message });
    }
  }

  async function makeConnectLink() {
    try {
      const r = await api<{ url: string }>(`/api/assistants/${assistantId}/connections/google`, { method: "POST" });
      setConnectLink(r.url);
      await navigator.clipboard?.writeText(r.url).catch(() => {});
    } catch (e) {
      setMessage({ tone: "error", text: (e as Error).message });
    }
  }

  const active = setup.settings.status === "active";
  const businessHours = form.hours.filter((h) => h.resource_key === null);
  const activeResources = form.resources.filter((r) => r.active);

  return (
    <div className="space-y-5">
      {/* Status */}
      <Card className="p-5 flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h2 className="font-semibold flex items-center gap-2">
            <CalendarClock size={17} aria-hidden /> Online booking {active ? <Badge tone="green">On</Badge> : <Badge>Off</Badge>}
          </h2>
          <p className="text-sm text-slate-500 mt-0.5 max-w-2xl">
            The assistant finds free times from your hours and calendars, and books, moves or cancels appointments. Customers always confirm on a card
            first. Free times are worked out by HelpHai, never guessed by the AI.
          </p>
          {!canBook && <p className="text-sm text-amber-700 mt-1">Booking needs the Growth or Agency plan, and Actions turned on in Actions → Mode &amp; playbook.</p>}
        </div>
        <div className="flex gap-2">
          {active ? (
            <Button variant="secondary" disabled={saving} onClick={() => save("draft")}>
              Turn off
            </Button>
          ) : (
            <Button disabled={saving || !canBook} onClick={() => save("active")}>
              Turn on booking
            </Button>
          )}
        </div>
      </Card>

      {setup.alerts.length > 0 && (
        <Card className="p-4 border-amber-200 bg-amber-50/50" role="status">
          <ul className="space-y-1 text-sm text-amber-900">
            {setup.alerts.map((a) => (
              <li key={a.id} className="flex gap-2">
                <AlertTriangle size={15} className="mt-0.5 shrink-0" aria-hidden /> {a.message}
              </li>
            ))}
          </ul>
        </Card>
      )}

      {message && (
        <p role={message.tone === "error" ? "alert" : "status"} className={cx("text-sm", message.tone === "error" ? "text-red-600" : "text-emerald-700")}>
          {message.text}
        </p>
      )}

      {/* Calendars */}
      <Card className="p-5 space-y-3">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div>
            <h3 className="font-semibold">Google Calendar</h3>
            <p className="text-sm text-slate-500">Optional. Without it, HelpHai keeps the calendar and you see bookings in Appointments → Bookings.</p>
          </div>
          <div className="flex gap-2 flex-wrap">
            {googleReady ? (
              <>
                <a
                  href={`/api/assistants/${assistantId}/connections/google`}
                  className="inline-flex items-center gap-2 rounded-lg px-3.5 min-h-11 sm:min-h-9 text-sm font-medium bg-brand-600 text-white hover:bg-brand-700 shadow-sm"
                >
                  <CalendarPlus size={16} aria-hidden /> Connect Google Calendar
                </a>
                <Button variant="secondary" onClick={makeConnectLink} title="For when your client owns the Google account">
                  <Link2 size={16} aria-hidden /> Link for your client
                </Button>
              </>
            ) : (
              <Badge tone="amber">Google sign-in isn&apos;t set up on this server</Badge>
            )}
          </div>
        </div>
        {connectLink && (
          <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 text-sm">
            <p className="text-slate-600">Send this to your client. It works once, for 24 hours, and only for this assistant (copied to your clipboard):</p>
            <code className="block mt-1 break-all text-slate-900">{connectLink}</code>
          </div>
        )}
        {connections.length > 0 && (
          <ul className="divide-y divide-slate-100">
            {connections.map((c) => (
              <li key={c.id} className="py-2 flex items-center justify-between gap-3 flex-wrap">
                <div className="text-sm">
                  <span className="font-medium">{c.account_label || c.label}</span>{" "}
                  <Badge tone={STATUS_TONE[c.status] || "slate"}>{STATUS_LABEL[c.status] || c.status}</Badge>
                  {c.status_reason && c.status !== "connected" && <span className="text-slate-500 ml-2">{c.status_reason}</span>}
                </div>
                <div className="flex gap-2">
                  {c.status === "needs_reconnect" && googleReady && (
                    <a href={`/api/assistants/${assistantId}/connections/google`} className="text-sm font-medium text-brand-700 underline underline-offset-2 min-h-11 sm:min-h-0 inline-flex items-center">
                      Sign in again
                    </a>
                  )}
                  <Button variant="ghost" onClick={() => disconnect(c.id)} aria-label={`Disconnect ${c.account_label || c.label}`}>
                    <Trash2 size={15} aria-hidden /> Disconnect
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {/* Draft */}
      <Card className="p-5 space-y-3">
        <div>
          <h3 className="font-semibold flex items-center gap-2">
            <Sparkles size={16} aria-hidden /> Draft my setup
          </h3>
          <p className="text-sm text-slate-500">
            HelpHai reads your playbook, your knowledge base and the last 8 weeks of the calendars you pick (times and titles only), and suggests services,
            hours and rules. Anything it isn&apos;t sure of is marked &ldquo;please check&rdquo;. Nothing changes until you apply it.
          </p>
        </div>
        {draft?.status === "running" ? (
          <p className="text-sm text-slate-600" role="status">
            Reading your calendars and information… this takes up to a minute.
          </p>
        ) : draft?.status === "ready" && draftEdit ? (
          <DraftReview draft={draftEdit} summary={draft.evidence_summary} onChange={setDraftEdit} onApply={applyDraft} onDiscard={discardDraft} />
        ) : (
          <>
            {draft?.status === "failed" && <p className="text-sm text-red-600">The last draft failed{draft.error ? `: ${draft.error}` : ""}. Try again.</p>}
            {allCalendars.length > 0 && (
              <fieldset className="space-y-1">
                <legend className="text-sm font-medium text-slate-800 mb-1">Calendars to learn from (one per staff member or room)</legend>
                {allCalendars.map(({ cal }) => (
                  <label key={cal.id} className="flex items-center gap-2 text-sm min-h-9">
                    <input type="checkbox" checked={Boolean(draftPick[cal.id])} onChange={(e) => setDraftPick((p) => ({ ...p, [cal.id]: e.target.checked }))} />
                    {cal.summary}
                    {cal.primary && <span className="text-slate-500">(main)</span>}
                  </label>
                ))}
              </fieldset>
            )}
            <Button variant="secondary" onClick={startDraft} disabled={!canBook}>
              <Sparkles size={16} aria-hidden /> {allCalendars.length ? "Draft my setup" : "Draft from my playbook and knowledge base"}
            </Button>
          </>
        )}
      </Card>

      {/* Manual setup */}
      <Card className="p-5 space-y-6">
        <section aria-labelledby="sched-people">
          <div className="flex items-center justify-between mb-2">
            <h3 id="sched-people" className="font-semibold">
              Staff and rooms
            </h3>
            <Button
              variant="ghost"
              onClick={() =>
                edit((f) => {
                  f.resources.push({ key: `new-${Date.now()}`, name: "", kind: "staff", calendar_source: "filewell", connection_id: null, calendar_id: null, public_name: null, active: true, review_note: null });
                  return f;
                })
              }
            >
              <Plus size={15} aria-hidden /> Add
            </Button>
          </div>
          {!activeResources.length && <p className="text-sm text-slate-500">Add at least one person, chair or room that takes appointments.</p>}
          <ul className="space-y-3">
            {form.resources.map((r, i) =>
              !r.active ? null : (
                <li key={r.key} className="rounded-lg border border-slate-200 p-3">
                  <div className="grid sm:grid-cols-4 gap-2">
                    <div>
                      <Label>Name</Label>
                      <Input value={r.name} onChange={(e) => edit((f) => ((f.resources[i].name = e.target.value), f))} placeholder="Dr Mehta, Chair 2" />
                    </div>
                    <div>
                      <Label hint="Leave empty to keep it private">Name customers see</Label>
                      <Input value={r.public_name ?? ""} onChange={(e) => edit((f) => ((f.resources[i].public_name = e.target.value || null), f))} />
                    </div>
                    <div className="sm:col-span-2">
                      <Label>Calendar</Label>
                      <select
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 min-h-11 sm:min-h-9 text-sm"
                        value={r.calendar_source === "google" ? `${r.connection_id}|${r.calendar_id}` : "filewell"}
                        onChange={(e) =>
                          edit((f) => {
                            const v = e.target.value;
                            if (v === "filewell") Object.assign(f.resources[i], { calendar_source: "filewell", connection_id: null, calendar_id: null });
                            else {
                              const [connection_id, ...rest] = v.split("|");
                              Object.assign(f.resources[i], { calendar_source: "google", connection_id, calendar_id: rest.join("|") });
                            }
                            return f;
                          })
                        }
                      >
                        <option value="filewell">HelpHai calendar (no Google)</option>
                        {r.calendar_source === "google" && !allCalendars.some(({ cal, connection }) => cal.id === r.calendar_id && connection.id === r.connection_id) && (
                          <option value={`${r.connection_id}|${r.calendar_id}`}>{r.calendar_id}</option>
                        )}
                        {allCalendars.map(({ connection, cal }) => (
                          <option key={`${connection.id}|${cal.id}`} value={`${connection.id}|${cal.id}`}>
                            Google: {cal.summary}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <div className="mt-2 flex justify-end">
                    <Button variant="ghost" onClick={() => edit((f) => ((f.resources[i].active = false), f))} aria-label={`Remove ${r.name || "this resource"}`}>
                      <Trash2 size={15} aria-hidden /> Remove
                    </Button>
                  </div>
                  <ReviewNote note={r.review_note} onClear={() => edit((f) => ((f.resources[i].review_note = null), f))} />
                </li>
              ),
            )}
          </ul>
        </section>

        <section aria-labelledby="sched-services">
          <div className="flex items-center justify-between mb-2">
            <h3 id="sched-services" className="font-semibold">
              Services
            </h3>
            <Button
              variant="ghost"
              onClick={() =>
                edit((f) => {
                  f.services.push({ key: `new-${Date.now()}`, name: "", aliases: [], duration_min: 30, buffer_before_min: 0, buffer_after_min: 0, price_text: null, bookable_online: true, active: true, resource_keys: [], review_note: null });
                  return f;
                })
              }
            >
              <Plus size={15} aria-hidden /> Add
            </Button>
          </div>
          <ul className="space-y-3">
            {form.services.map((s, i) =>
              !s.active ? null : (
                <li key={s.key} className="rounded-lg border border-slate-200 p-3 space-y-2">
                  <div className="grid sm:grid-cols-6 gap-2">
                    <div className="sm:col-span-2">
                      <Label>Service</Label>
                      <Input value={s.name} onChange={(e) => edit((f) => ((f.services[i].name = e.target.value), f))} placeholder="Haircut" />
                    </div>
                    <div>
                      <Label>Minutes</Label>
                      <Input type="number" min={5} max={600} value={s.duration_min} onChange={(e) => edit((f) => ((f.services[i].duration_min = num(e.target.value)), f))} />
                    </div>
                    <div>
                      <Label hint="Clean-up time">Gap after</Label>
                      <Input type="number" min={0} max={240} value={s.buffer_after_min} onChange={(e) => edit((f) => ((f.services[i].buffer_after_min = num(e.target.value)), f))} />
                    </div>
                    <div className="sm:col-span-2">
                      <Label>Price (shown as written)</Label>
                      <Input value={s.price_text ?? ""} onChange={(e) => edit((f) => ((f.services[i].price_text = e.target.value || null), f))} placeholder="₹300" />
                    </div>
                  </div>
                  <div>
                    <Label hint="Other names customers use, separated by commas">Also called</Label>
                    <Input
                      value={s.aliases.join(", ")}
                      onChange={(e) => edit((f) => ((f.services[i].aliases = e.target.value.split(",").map((x) => x.trim()).filter(Boolean).slice(0, 10)), f))}
                      placeholder="hair cut, baal katwana"
                    />
                  </div>
                  <fieldset>
                    <legend className="text-sm font-medium text-slate-800">Who can do it</legend>
                    <p className="text-xs text-slate-500">None ticked = everyone.</p>
                    <div className="flex flex-wrap gap-x-4">
                      {activeResources.map((r) => (
                        <label key={r.key} className="flex items-center gap-2 text-sm min-h-9">
                          <input
                            type="checkbox"
                            checked={s.resource_keys.includes(r.key)}
                            onChange={(e) =>
                              edit((f) => {
                                const k = f.services[i].resource_keys.filter((x) => x !== r.key);
                                f.services[i].resource_keys = e.target.checked ? [...k, r.key] : k;
                                return f;
                              })
                            }
                          />
                          {r.name || "Unnamed"}
                        </label>
                      ))}
                    </div>
                  </fieldset>
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <label className="flex items-center gap-2 text-sm min-h-9">
                      <input type="checkbox" checked={s.bookable_online} onChange={(e) => edit((f) => ((f.services[i].bookable_online = e.target.checked), f))} />
                      Customers can book it online (otherwise the assistant offers a callback)
                    </label>
                    <Button variant="ghost" onClick={() => edit((f) => ((f.services[i].active = false), f))} aria-label={`Remove ${s.name || "this service"}`}>
                      <Trash2 size={15} aria-hidden /> Remove
                    </Button>
                  </div>
                  <ReviewNote note={s.review_note} onClear={() => edit((f) => ((f.services[i].review_note = null), f))} />
                </li>
              ),
            )}
          </ul>
        </section>

        <section aria-labelledby="sched-hours">
          <h3 id="sched-hours" className="font-semibold mb-2">
            Opening hours
          </h3>
          <ul className="space-y-1.5">
            {DAYS.map((day, wd) => {
              const rows = businessHours.filter((h) => h.weekday === wd);
              const h = rows[0];
              return (
                <li key={day} className="flex items-center gap-3 flex-wrap">
                  <label className="flex items-center gap-2 w-36 text-sm min-h-9">
                    <input
                      type="checkbox"
                      checked={Boolean(h)}
                      onChange={(e) =>
                        edit((f) => {
                          f.hours = f.hours.filter((x) => !(x.resource_key === null && x.weekday === wd));
                          if (e.target.checked) f.hours.push({ resource_key: null, weekday: wd, open: "10:00", close: "18:00", review_note: null });
                          return f;
                        })
                      }
                    />
                    {day}
                  </label>
                  {h ? (
                    <>
                      <Input
                        type="time"
                        aria-label={`${day} opens`}
                        className="w-32"
                        value={h.open}
                        onChange={(e) => edit((f) => ((f.hours.find((x) => x.resource_key === null && x.weekday === wd)!.open = e.target.value), f))}
                      />
                      <span className="text-sm text-slate-500">to</span>
                      <Input
                        type="time"
                        aria-label={`${day} closes`}
                        className="w-32"
                        value={h.close}
                        onChange={(e) => edit((f) => ((f.hours.find((x) => x.resource_key === null && x.weekday === wd)!.close = e.target.value), f))}
                      />
                      {rows.length > 1 && <span className="text-xs text-slate-500">+{rows.length - 1} more period</span>}
                      <div className="basis-full">
                        <ReviewNote note={h.review_note} onClear={() => edit((f) => ((f.hours.find((x) => x.resource_key === null && x.weekday === wd)!.review_note = null), f))} />
                      </div>
                    </>
                  ) : (
                    <span className="text-sm text-slate-500">Closed</span>
                  )}
                </li>
              );
            })}
          </ul>
        </section>

        <section aria-labelledby="sched-closed">
          <div className="flex items-center justify-between mb-2">
            <h3 id="sched-closed" className="font-semibold">
              Holidays and leave
            </h3>
            <Button
              variant="ghost"
              onClick={() =>
                edit((f) => {
                  const today = new Date().toISOString().slice(0, 10);
                  f.exceptions.push({ resource_key: null, date_from: today, date_to: today, open: null, close: null, note: null });
                  return f;
                })
              }
            >
              <Plus size={15} aria-hidden /> Add
            </Button>
          </div>
          <ul className="space-y-2">
            {form.exceptions.map((e, i) => (
              <li key={i} className="flex items-end gap-2 flex-wrap">
                <div>
                  <Label>From</Label>
                  <Input type="date" value={e.date_from} onChange={(ev) => edit((f) => ((f.exceptions[i].date_from = ev.target.value), f))} />
                </div>
                <div>
                  <Label>To</Label>
                  <Input type="date" value={e.date_to} onChange={(ev) => edit((f) => ((f.exceptions[i].date_to = ev.target.value), f))} />
                </div>
                <div>
                  <Label>Who</Label>
                  <select
                    className="rounded-lg border border-slate-300 bg-white px-3 min-h-11 sm:min-h-9 text-sm"
                    value={e.resource_key ?? ""}
                    onChange={(ev) => edit((f) => ((f.exceptions[i].resource_key = ev.target.value || null), f))}
                  >
                    <option value="">Whole business</option>
                    {activeResources.map((r) => (
                      <option key={r.key} value={r.key}>
                        {r.name || "Unnamed"}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex-1 min-w-40">
                  <Label>Note</Label>
                  <Input value={e.note ?? ""} onChange={(ev) => edit((f) => ((f.exceptions[i].note = ev.target.value || null), f))} placeholder="Diwali" />
                </div>
                <Button variant="ghost" onClick={() => edit((f) => (f.exceptions.splice(i, 1), f))} aria-label="Remove this closure">
                  <X size={15} aria-hidden />
                </Button>
              </li>
            ))}
            {!form.exceptions.length && <p className="text-sm text-slate-500">Closed days and staff leave. The assistant won&apos;t offer times on them.</p>}
          </ul>
        </section>

        <section aria-labelledby="sched-rules">
          <h3 id="sched-rules" className="font-semibold mb-2">
            Rules
          </h3>
          <div className="grid sm:grid-cols-3 gap-3">
            {(
              [
                ["min_notice_min", "Notice before a booking (minutes)", 0, 10080],
                ["cancel_window_min", "Customers can change or cancel until (minutes before)", 0, 10080],
                ["booking_window_days", "Book up to (days ahead)", 1, 365],
                ["slot_step_min", "Start times every (minutes)", 5, 120],
                ["max_active_per_customer", "Upcoming bookings per customer", 1, 20],
                ["hold_ttl_min", "Hold a time while the customer confirms (minutes)", 2, 30],
              ] as const
            ).map(([k, label, min, max]) => (
              <div key={k}>
                <Label>{label}</Label>
                <Input type="number" min={min} max={max} value={form.settings[k]} onChange={(e) => edit((f) => ((f.settings[k] = num(e.target.value)), f))} />
              </div>
            ))}
          </div>
          <label className="mt-3 flex items-center gap-2 text-sm min-h-9">
            <input type="checkbox" checked={form.settings.include_customer_name} onChange={(e) => edit((f) => ((f.settings.include_customer_name = e.target.checked), f))} />
            Put the customer&apos;s name on calendar events (off by default; phone numbers are never added)
          </label>
        </section>

        <div className="flex items-center gap-3 border-t border-slate-100 pt-4">
          <Button onClick={() => save()} disabled={saving || !dirty}>
            {saving ? "Saving…" : "Save"}
          </Button>
          {!dirty && message?.tone === "ok" && (
            <span className="text-sm text-emerald-700 flex items-center gap-1">
              <Check size={15} aria-hidden /> Saved
            </span>
          )}
        </div>
      </Card>
    </div>
  );
}

function DraftReview({ draft, summary, onChange, onApply, onDiscard }: { draft: DraftDoc; summary: string; onChange: (d: DraftDoc) => void; onApply: () => void; onDiscard: () => void }) {
  const set = (fn: (d: DraftDoc) => void) => {
    const d = structuredClone(draft);
    fn(d);
    onChange(d);
  };
  const checks = draft.services.filter((s) => s.review_note).length + draft.hours.filter((h) => h.review_note).length + (draft.settings.review_note ? 1 : 0);
  return (
    <div className="space-y-3">
      <p className="text-sm text-slate-600">
        Draft ready ({summary || "no calendars"}). {checks > 0 ? `${checks} item${checks === 1 ? "" : "s"} to check.` : "Looks complete."} Edit or remove anything, then apply.
      </p>
      <div className="rounded-lg border border-slate-200 divide-y divide-slate-100">
        {draft.services.map((s, i) => (
          <div key={i} className="p-3">
            <div className="flex items-center gap-2 flex-wrap">
              <Input aria-label="Service name" className="sm:w-56" value={s.name} onChange={(e) => set((d) => (d.services[i].name = e.target.value))} />
              <Input aria-label="Minutes" type="number" className="w-24" value={s.duration_min} onChange={(e) => set((d) => (d.services[i].duration_min = num(e.target.value) || 5))} />
              <span className="text-sm text-slate-500">min{s.price_text ? ` · ${s.price_text}` : ""}</span>
              <Button variant="ghost" onClick={() => set((d) => d.services.splice(i, 1))} aria-label={`Leave out ${s.name}`}>
                <Trash2 size={15} aria-hidden />
              </Button>
            </div>
            <ReviewNote note={s.review_note} />
          </div>
        ))}
        <div className="p-3 text-sm">
          <span className="font-medium">Hours: </span>
          {draft.hours.length
            ? [...draft.hours]
                .sort((a, b) => a.weekday - b.weekday)
                .map((h) => `${DAYS[h.weekday].slice(0, 3)} ${h.open}–${h.close}`)
                .join(", ")
            : "none found"}
          {draft.hours.filter((h) => h.review_note).map((h) => (
            <ReviewNote key={h.weekday} note={`${DAYS[h.weekday]}: ${h.review_note}`} />
          ))}
        </div>
        <div className="p-3 text-sm">
          <span className="font-medium">Rules: </span>
          {draft.settings.min_notice_min} min notice, cancel until {draft.settings.cancel_window_min} min before, book up to {draft.settings.booking_window_days} days ahead.
          <ReviewNote note={draft.settings.review_note} />
        </div>
      </div>
      <div className="flex gap-2">
        <Button onClick={onApply} disabled={!draft.services.length || !draft.hours.length}>
          Apply and turn on booking
        </Button>
        <Button variant="secondary" onClick={onDiscard}>
          Discard
        </Button>
      </div>
    </div>
  );
}
