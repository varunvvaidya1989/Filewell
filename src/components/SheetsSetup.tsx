"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, FileSpreadsheet, Pencil, Plus, Trash2 } from "lucide-react";
import { api } from "@/lib/client";
import type { MappingInput, recordsSetup } from "@/lib/sheets-admin";
import { Badge, Button, Card, Input, Label, cx } from "./ui";

type Setup = ReturnType<typeof recordsSetup>;
type Mapping = Setup["mappings"][number];
type Inspect = { title: string; tabs: { title: string }[]; tab: string | null; headers: string[]; samples: string[][] };
type Col = { header: string; include: boolean; access: "rw" | "ro" | "hidden"; type: "text" | "number" | "date" | "phone" | "enum"; enumText: string; description: string; required: boolean };
type Editor = {
  mappingId: string | null;
  connection_id: string;
  spreadsheet_id: string;
  spreadsheet_title: string;
  tabs: string[];
  sheet_title: string;
  header_row: number;
  samples: string[][];
  record_noun: string;
  key_column: string;
  identity_column: string;
  ref_column: string;
  cols: Col[];
  allow_add: boolean;
  allow_update: boolean;
};

const STATUS_TONE: Record<string, "green" | "amber" | "red" | "slate"> = { connected: "green", degraded: "amber", needs_review: "amber", needs_reconnect: "red", unreachable: "red", disabled: "slate" };
const STATUS_LABEL: Record<string, string> = { connected: "Connected", degraded: "Some errors", needs_review: "Needs review", needs_reconnect: "Sign in again", unreachable: "Not responding", disabled: "Off" };

// Minimal typing for the Google Picker (loaded from apis.google.com at runtime).
type PickerDoc = { id: string; name: string };
type PickerApi = {
  PickerBuilder: new () => {
    addView(v: unknown): PickerBuilderT;
  };
  DocsView: new (viewId: unknown) => { setMode(m: unknown): unknown };
  ViewId: { SPREADSHEETS: unknown };
  DocsViewMode: { LIST: unknown };
  Action: { PICKED: string; CANCEL: string };
};
type PickerBuilderT = {
  addView(v: unknown): PickerBuilderT;
  setOAuthToken(t: string): PickerBuilderT;
  setDeveloperKey(k: string): PickerBuilderT;
  setAppId(id: string): PickerBuilderT;
  setCallback(cb: (d: { action: string; docs?: PickerDoc[] }) => void): PickerBuilderT;
  build(): { setVisible(v: boolean): void };
};
declare global {
  interface Window {
    gapi?: { load(name: string, cb: () => void): void };
    google?: { picker: PickerApi };
  }
}

let pickerLoading: Promise<PickerApi> | null = null;
function loadPicker(): Promise<PickerApi> {
  if (window.google?.picker) return Promise.resolve(window.google.picker);
  pickerLoading ??= new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://apis.google.com/js/api.js";
    s.async = true;
    s.onload = () => window.gapi!.load("picker", () => (window.google?.picker ? resolve(window.google.picker) : reject(new Error("Google Picker didn't load"))));
    s.onerror = () => {
      pickerLoading = null;
      reject(new Error("Google Picker didn't load. Check your connection and try again."));
    };
    document.head.appendChild(s);
  });
  return pickerLoading;
}

function colsFrom(headers: string[], m: Mapping | null): Col[] {
  return headers
    .filter((h) => h)
    .map((h) => {
      const c = m?.columns.find((x) => x.header === h);
      return {
        header: h,
        include: Boolean(c),
        access: c?.access ?? "ro",
        type: c?.type ?? (/phone|mobile|whatsapp/i.test(h) ? "phone" : /date|dob|due/i.test(h) ? "date" : "text"),
        enumText: c?.enum?.join(", ") ?? "",
        description: c?.description ?? "",
        required: Boolean(c?.required),
      };
    });
}

export function SheetsSetup({ assistantId, initial, canUse, googleReady }: { assistantId: string; initial: Setup; canUse: boolean; googleReady: boolean }) {
  const router = useRouter();
  const [setup, setSetup] = useState(initial);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const err = (e: unknown) => setMessage({ tone: "error", text: (e as Error).message });

  const inspect = (o: { connection: string; spreadsheet: string; tab?: string | null; headerRow?: number }) =>
    api<Inspect>(
      `/api/assistants/${assistantId}/sheets/inspect?${new URLSearchParams({
        connection: o.connection,
        spreadsheet: o.spreadsheet,
        ...(o.tab ? { tab: o.tab } : {}),
        header_row: String(o.headerRow ?? 1),
      })}`,
    );

  async function pick(connectionId: string) {
    setMessage(null);
    setBusy(true);
    try {
      const [picker, tok] = await Promise.all([
        loadPicker(),
        api<{ accessToken: string; apiKey: string; appId: string }>(`/api/assistants/${assistantId}/connections/google/picker-token?connection=${connectionId}`),
      ]);
      const view = new picker.DocsView(picker.ViewId.SPREADSHEETS);
      view.setMode(picker.DocsViewMode.LIST);
      new picker.PickerBuilder()
        .addView(view)
        .setOAuthToken(tok.accessToken)
        .setDeveloperKey(tok.apiKey)
        .setAppId(tok.appId)
        .setCallback(async (d) => {
          if (d.action !== picker.Action.PICKED || !d.docs?.[0]) return;
          try {
            const info = await inspect({ connection: connectionId, spreadsheet: d.docs[0].id });
            openEditor(null, connectionId, d.docs[0].id, info, 1);
          } catch (e) {
            err(e);
          }
        })
        .build()
        .setVisible(true);
    } catch (e) {
      err(e);
    }
    setBusy(false);
  }

  function openEditor(m: Mapping | null, connectionId: string, spreadsheetId: string, info: Inspect, headerRow: number) {
    setEditor({
      mappingId: m?.id ?? null,
      connection_id: connectionId,
      spreadsheet_id: spreadsheetId,
      spreadsheet_title: info.title,
      tabs: info.tabs.map((t) => t.title),
      sheet_title: info.tab || "",
      header_row: headerRow,
      samples: info.samples,
      record_noun: m?.record_noun ?? "record",
      key_column: m?.key_column ?? "",
      identity_column: m?.identity_column ?? info.headers.find((h) => /phone|mobile|whatsapp/i.test(h)) ?? "",
      ref_column: m?.ref_column ?? info.headers.find((h) => /helphai|filewell|^ref(erence)?$/i.test(h)) ?? "",
      cols: colsFrom(info.headers, m),
      allow_add: Boolean(m?.allow_add),
      allow_update: Boolean(m?.allow_update),
    });
  }

  async function edit(m: Mapping) {
    setMessage(null);
    try {
      const info = await inspect({ connection: m.connection_id, spreadsheet: m.spreadsheet_id, tab: m.sheet_title, headerRow: m.header_row });
      openEditor(m, m.connection_id, m.spreadsheet_id, info, m.header_row);
    } catch (e) {
      err(e);
    }
  }

  async function reload(tab: string, headerRow: number) {
    if (!editor) return;
    try {
      const info = await inspect({ connection: editor.connection_id, spreadsheet: editor.spreadsheet_id, tab, headerRow });
      const m = setup.mappings.find((x) => x.id === editor.mappingId) ?? null;
      setEditor({ ...editor, sheet_title: info.tab || tab, header_row: headerRow, samples: info.samples, cols: colsFrom(info.headers, m) });
    } catch (e) {
      err(e);
    }
  }

  async function save() {
    if (!editor) return;
    setBusy(true);
    setMessage(null);
    const body: MappingInput = {
      connection_id: editor.connection_id,
      spreadsheet_id: editor.spreadsheet_id,
      sheet_title: editor.sheet_title,
      header_row: editor.header_row,
      record_noun: editor.record_noun.trim(),
      key_column: editor.key_column || null,
      identity_column: editor.identity_column || null,
      ref_column: editor.ref_column || null,
      columns: editor.cols
        .filter((c) => c.include && c.header !== editor.identity_column && c.header !== editor.ref_column)
        .map((c) => ({
          header: c.header,
          access: c.access,
          type: c.type,
          ...(c.type === "enum" ? { enum: c.enumText.split(",").map((s) => s.trim()).filter(Boolean) } : {}),
          ...(c.description.trim() ? { description: c.description.trim() } : {}),
          ...(c.required ? { required: true } : {}),
        })),
      allow_add: editor.allow_add,
      allow_update: editor.allow_update,
    };
    try {
      const s = await api<Setup>(editor.mappingId ? `/api/assistants/${assistantId}/sheets/${editor.mappingId}` : `/api/assistants/${assistantId}/sheets`, {
        method: editor.mappingId ? "PUT" : "POST",
        json: body,
      });
      setSetup(s);
      setEditor(null);
      setMessage({ tone: "ok", text: "Saved. The assistant can use this sheet now." });
      router.refresh();
    } catch (e) {
      err(e);
    }
    setBusy(false);
  }

  async function remove(m: Mapping) {
    if (!window.confirm(`Stop using the ${m.record_noun} sheet "${m.sheet_title}"? Nothing in the sheet is changed.`)) return;
    try {
      setSetup(await api<Setup>(`/api/assistants/${assistantId}/sheets/${m.id}`, { method: "DELETE" }));
    } catch (e) {
      err(e);
    }
  }

  async function disconnect(id: string) {
    if (!window.confirm("Disconnect this Google account? The sheets mapped through it are removed from the assistant.")) return;
    try {
      await api(`/api/assistants/${assistantId}/connections?connection=${id}`, { method: "DELETE" });
      setSetup(await api<Setup>(`/api/assistants/${assistantId}/sheets`));
    } catch (e) {
      err(e);
    }
  }

  const setCol = (i: number, patch: Partial<Col>) => editor && setEditor({ ...editor, cols: editor.cols.map((c, j) => (j === i ? { ...c, ...patch } : c)) });
  const headers = editor?.cols.map((c) => c.header) ?? [];

  return (
    <div className="space-y-5">
      <Card className="p-5">
        <h2 className="font-semibold flex items-center gap-2">
          <FileSpreadsheet size={17} aria-hidden /> Records from Google Sheets
        </h2>
        <p className="text-sm text-slate-500 mt-0.5 max-w-2xl">
          Let the assistant look up rows in your sheets (orders, students, fees), and, if you allow it, add or change them. You choose which columns it can see.
          With a phone column, customers only ever see and change their own rows. Every change is shown to the customer on a card to confirm first.
        </p>
        {!canUse && <p className="text-sm text-amber-700 mt-1">Records need the Growth or Agency plan, and Actions turned on in Actions → Mode &amp; playbook.</p>}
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

      {/* Google accounts */}
      <Card className="p-5 space-y-3">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <h3 className="font-semibold">Google account</h3>
          {googleReady && canUse && (
            <a
              href={`/api/assistants/${assistantId}/connections/google?purpose=sheets`}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-slate-300 px-3 text-sm font-medium hover:bg-slate-50 transition-colors duration-200"
            >
              <Plus size={15} aria-hidden /> Connect Google Sheets
            </a>
          )}
        </div>
        {!googleReady && <p className="text-sm text-slate-500">Google sign-in isn&apos;t set up on this server.</p>}
        <p className="text-xs text-slate-500">HelpHai can only open the spreadsheets you pick. It can&apos;t see the rest of your Drive.</p>
        {setup.connections.length === 0 ? (
          <p className="text-sm text-slate-500">No Google account connected yet.</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {setup.connections.map((c) => (
              <li key={c.id} className="py-2.5 flex items-center justify-between gap-3 flex-wrap">
                <div className="text-sm">
                  <span className="font-medium">{c.account_label || c.label}</span> <Badge tone={STATUS_TONE[c.status]}>{STATUS_LABEL[c.status] || c.status}</Badge>
                </div>
                <div className="flex gap-2">
                  {c.can_pick && setup.picker && c.status !== "needs_reconnect" && (
                    <Button variant="secondary" disabled={busy || !canUse} onClick={() => pick(c.id)}>
                      <Plus size={15} aria-hidden /> Add a sheet
                    </Button>
                  )}
                  <Button variant="ghost" onClick={() => disconnect(c.id)} aria-label={`Disconnect ${c.account_label || c.label}`}>
                    <Trash2 size={15} aria-hidden />
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
        {setup.connections.length > 0 && !setup.picker && <p className="text-sm text-amber-700">The Google file picker isn&apos;t set up on this server (GOOGLE_PICKER_API_KEY, GOOGLE_PROJECT_NUMBER).</p>}
        {setup.connections.some((c) => !c.can_pick) && <p className="text-xs text-slate-500">Only the person who connected an account can pick its spreadsheets.</p>}
      </Card>

      {/* Mapped sheets */}
      {setup.mappings.length > 0 && (
        <Card className="p-5 space-y-3">
          <h3 className="font-semibold">Sheets the assistant uses</h3>
          <ul className="divide-y divide-slate-100">
            {setup.mappings.map((m) => (
              <li key={m.id} className="py-3 flex items-start justify-between gap-3 flex-wrap">
                <div className="text-sm">
                  <div className="font-medium">
                    {m.record_noun[0].toUpperCase() + m.record_noun.slice(1)}s{" "}
                    {m.status === "active" ? <Badge tone="green">In use</Badge> : <Badge tone="amber">Needs a look</Badge>}
                  </div>
                  <div className="text-slate-500">
                    {m.spreadsheet_title || "Spreadsheet"} → {m.sheet_title} · {m.columns.filter((c) => c.access !== "hidden").length} columns visible
                    {m.allow_add ? " · can add" : ""}
                    {m.allow_update ? " · can change" : ""}
                    {m.identity_column ? ` · own rows only (${m.identity_column})` : ""}
                  </div>
                  {m.status !== "active" && m.status_reason && <div className="text-amber-700 mt-0.5">This sheet {m.status_reason}. Open it, check the columns and save to use it again.</div>}
                </div>
                <div className="flex gap-2">
                  <Button variant="secondary" onClick={() => edit(m)}>
                    <Pencil size={15} aria-hidden /> {m.status === "active" ? "Edit" : "Review"}
                  </Button>
                  <Button variant="ghost" onClick={() => remove(m)} aria-label={`Remove ${m.record_noun} sheet`}>
                    <Trash2 size={15} aria-hidden />
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {/* Mapping form */}
      {editor && (
        <Card className="p-5 space-y-4">
          <h3 className="font-semibold">{editor.spreadsheet_title || "Spreadsheet"}</h3>
          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <Label>Tab</Label>
              <select className="w-full min-h-10 rounded-lg border border-slate-300 px-2 text-sm" value={editor.sheet_title} onChange={(e) => reload(e.target.value, editor.header_row)}>
                {editor.tabs.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
            </div>
            <div>
              <Label hint="The row with the column names">Heading row</Label>
              <Input type="number" min={1} max={50} value={editor.header_row} onChange={(e) => reload(editor.sheet_title, Math.min(50, Math.max(1, Number(e.target.value) || 1)))} />
            </div>
            <div>
              <Label hint="One row is one…">Each row is a</Label>
              <Input value={editor.record_noun} maxLength={30} onChange={(e) => setEditor({ ...editor, record_noun: e.target.value })} placeholder="order" />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            {(
              [
                ["key_column", "Id column", "How customers name a row, e.g. Order ID"],
                ["identity_column", "Customer phone column", "Customers only see their own rows"],
                ["ref_column", "HelpHai reference column", "An empty column HelpHai writes to; needed to add rows"],
              ] as const
            ).map(([k, label, hint]) => (
              <div key={k}>
                <Label hint={hint}>{label}</Label>
                <select className="w-full min-h-10 rounded-lg border border-slate-300 px-2 text-sm" value={editor[k]} onChange={(e) => setEditor({ ...editor, [k]: e.target.value })}>
                  <option value="">None</option>
                  {headers.map((h) => (
                    <option key={h}>{h}</option>
                  ))}
                </select>
              </div>
            ))}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-slate-500">
                <tr>
                  <th className="py-2 pr-3 font-medium">Column</th>
                  <th className="py-2 pr-3 font-medium">Example</th>
                  <th className="py-2 pr-3 font-medium">Assistant can</th>
                  <th className="py-2 pr-3 font-medium">Type</th>
                  <th className="py-2 font-medium">What it means (optional)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {editor.cols.map((c, i) => {
                  const special = c.header === editor.identity_column || c.header === editor.ref_column;
                  return (
                    <tr key={c.header} className={cx(special && "text-slate-400")}>
                      <td className="py-2 pr-3 font-medium">{c.header}</td>
                      <td className="py-2 pr-3 text-slate-500 max-w-40 truncate">{editor.samples[0]?.[headers.indexOf(c.header)] ?? ""}</td>
                      <td className="py-2 pr-3">
                        {special ? (
                          <span className="text-xs">Filled by HelpHai</span>
                        ) : (
                          <select
                            className="min-h-9 rounded-md border border-slate-300 px-1.5 text-sm"
                            aria-label={`Access for ${c.header}`}
                            value={c.include ? c.access : "off"}
                            onChange={(e) => (e.target.value === "off" ? setCol(i, { include: false }) : setCol(i, { include: true, access: e.target.value as Col["access"] }))}
                          >
                            <option value="off">Not see</option>
                            <option value="ro">See</option>
                            <option value="rw">See and fill in</option>
                          </select>
                        )}
                      </td>
                      <td className="py-2 pr-3">
                        {!special && c.include && (
                          <select className="min-h-9 rounded-md border border-slate-300 px-1.5 text-sm" aria-label={`Type of ${c.header}`} value={c.type} onChange={(e) => setCol(i, { type: e.target.value as Col["type"] })}>
                            <option value="text">Text</option>
                            <option value="number">Number</option>
                            <option value="date">Date</option>
                            <option value="phone">Phone</option>
                            <option value="enum">One of a list</option>
                          </select>
                        )}
                      </td>
                      <td className="py-2 space-y-1">
                        {!special && c.include && (
                          <>
                            <Input value={c.description} maxLength={200} onChange={(e) => setCol(i, { description: e.target.value })} aria-label={`Meaning of ${c.header}`} />
                            {c.type === "enum" && (
                              <Input value={c.enumText} onChange={(e) => setCol(i, { enumText: e.target.value })} placeholder="Allowed values, separated by commas" aria-label={`Allowed values for ${c.header}`} />
                            )}
                            {c.access === "rw" && (
                              <label className="flex items-center gap-1.5 text-xs text-slate-600">
                                <input type="checkbox" checked={c.required} onChange={(e) => setCol(i, { required: e.target.checked })} /> Needed for a new row
                              </label>
                            )}
                          </>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">What the assistant may do</legend>
            <p className="text-sm text-slate-600">It can always look up rows. Customers confirm every change on a card first.</p>
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" className="mt-1" checked={editor.allow_add} onChange={(e) => setEditor({ ...editor, allow_add: e.target.checked })} />
              <span>
                Add new rows <span className="text-slate-500">(needs a HelpHai reference column, and at least one &ldquo;fill in&rdquo; column)</span>
              </span>
            </label>
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" className="mt-1" checked={editor.allow_update} onChange={(e) => setEditor({ ...editor, allow_update: e.target.checked })} />
              <span>
                Change a customer&apos;s own rows <span className="text-slate-500">(needs an id column and a phone column)</span>
              </span>
            </label>
          </fieldset>

          <div className="flex gap-2 justify-end">
            <Button variant="secondary" onClick={() => setEditor(null)}>
              Cancel
            </Button>
            <Button disabled={busy || !canUse} onClick={save}>
              Save
            </Button>
          </div>
        </Card>
      )}
    </div>
  );
}
