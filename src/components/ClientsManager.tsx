"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Copy, KeyRound, Link2, Trash2, UserPlus, Users } from "lucide-react";
import { api } from "@/lib/client";
import { Badge, Button, ButtonLink, Card, EmptyState, Input, Label, fmtDate } from "./ui";

type Perm = "knowledge" | "inbox" | "reply";
const PERMS: { id: Perm; label: string; hint: string }[] = [
  { id: "knowledge", label: "Edit knowledge", hint: "Add and remove documents, and test answers in the chat playground" },
  { id: "inbox", label: "Read inbox", hint: "See conversations from the website widget and WhatsApp" },
  { id: "reply", label: "Reply on WhatsApp", hint: "Take over WhatsApp chats and reply to customers themselves (includes reading the inbox)" },
];

type Assistant = { id: string; name: string };
type Client = { id: string; name: string; email: string; isClientAccount: boolean; access: { assistantId: string; assistantName: string; permissions: Perm[] }[] };
type Invite = { id: string; email: string; assistants: string[]; permissions: string[]; createdAt: number; expiresAt: number };

export function ClientsManager(props: {
  assistants: Assistant[];
  clients: Client[];
  invites: Invite[];
  seats: { used: number; limit: number };
  planName: string;
}) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [resetLinks, setResetLinks] = useState<Record<string, string>>({});

  async function makeResetLink(c: Client) {
    if (!confirm(`Create a password reset link for ${c.email}? Any earlier reset link for them stops working.`)) return;
    setError("");
    try {
      const { reset } = await api<{ reset: { url: string } }>(`/api/clients/${c.id}/reset-link`, { method: "POST" });
      setResetLinks((m) => ({ ...m, [c.id]: reset.url }));
    } catch (e) {
      setError((e as Error).message);
    }
  }

  if (props.seats.limit <= 0)
    return (
      <EmptyState icon={<Users size={36} />} title="Client logins are on Growth and Agency">
        <p>On the {props.planName} plan, only you can log in. Upgrade to give clients their own login.</p>
        <div className="mt-4"><ButtonLink href="/app/billing">See plans</ButtonLink></div>
      </EmptyState>
    );

  async function run(fn: () => Promise<unknown>) {
    setError("");
    try {
      await fn();
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <div className="space-y-6">
      <p className="text-sm text-slate-600">
        <span className="font-medium text-slate-900">{props.seats.used}</span> of {props.seats.limit} client logins used, including pending invites.
      </p>
      {error && <p role="alert" className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-md px-3 py-2">{error}</p>}

      <InviteForm assistants={props.assistants} full={props.seats.used >= props.seats.limit} />

      <section>
        <h2 className="text-sm font-semibold text-slate-800 mb-3">Clients</h2>
        {props.clients.length === 0 ? (
          <Card className="p-5 text-sm text-slate-500">No clients yet. Invite one above.</Card>
        ) : (
          <div className="space-y-3">
            {props.clients.map((c) => (
              <Card key={c.id} className="p-4">
                <div className="flex items-start justify-between gap-3 flex-wrap">
                  <div className="min-w-0">
                    <div className="font-medium truncate">{c.name || c.email}</div>
                    <div className="text-xs text-slate-500 truncate">{c.email}</div>
                  </div>
                  <div className="flex gap-2 flex-wrap">
                    {c.isClientAccount && (
                      <Button variant="secondary" onClick={() => makeResetLink(c)}>
                        <KeyRound size={15} /> Reset password
                      </Button>
                    )}
                    <Button
                      variant="danger"
                      onClick={() => confirm(`Remove ${c.email} from all your assistants? They won't be able to see them any more.`) && run(() => api(`/api/clients/${c.id}`, { method: "DELETE" }))}
                    >
                      <Trash2 size={15} /> Remove
                    </Button>
                  </div>
                </div>
                {resetLinks[c.id] && (
                  <LinkBox
                    title={`Password reset link for ${c.email}`}
                    note="Send it to them. It works once, expires in 24 hours, and won't be shown again. Setting a new password logs them out everywhere else."
                    url={resetLinks[c.id]}
                  />
                )}
                <table className="mt-3 w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs text-slate-500">
                      <th className="font-medium py-1">Assistant</th>
                      {PERMS.map((p) => <th key={p.id} className="font-medium py-1 w-32">{p.label}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {c.access.map((a) => (
                      <tr key={a.assistantId} className="border-t border-slate-100">
                        <td className="py-2 pr-2">{a.assistantName}</td>
                        {PERMS.map((p) => {
                          const on = a.permissions.includes(p.id);
                          const next = on ? a.permissions.filter((x) => x !== p.id) : [...a.permissions, p.id];
                          return (
                            <td key={p.id} className="py-2">
                              <input
                                type="checkbox"
                                className="h-5 w-5 accent-brand-600"
                                checked={on}
                                aria-label={`${p.label} on ${a.assistantName} for ${c.email}`}
                                onChange={() => {
                                  if (!next.length && !confirm(`This removes ${c.email}'s access to ${a.assistantName}. Continue?`)) return;
                                  run(() => api(`/api/clients/${c.id}`, { method: "PATCH", json: { assistantId: a.assistantId, permissions: next } }));
                                }}
                              />
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Card>
            ))}
          </div>
        )}
      </section>

      {props.invites.length > 0 && (
        <section>
          <h2 className="text-sm font-semibold text-slate-800 mb-3">Pending invites</h2>
          <div className="space-y-2">
            {props.invites.map((i) => (
              <Card key={i.id} className="p-4 flex items-center justify-between gap-3 flex-wrap">
                <div className="min-w-0 text-sm">
                  <div className="font-medium truncate">{i.email}</div>
                  <div className="text-xs text-slate-500">
                    {i.assistants.join(", ")} · {i.permissions.map((p) => PERMS.find((x) => x.id === p)?.label || p).join(", ")} · expires {fmtDate(i.expiresAt)}
                  </div>
                </div>
                <Button variant="secondary" onClick={() => run(() => api(`/api/clients/invites/${i.id}`, { method: "DELETE" }))}>
                  Cancel invite
                </Button>
              </Card>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function InviteForm({ assistants, full }: { assistants: Assistant[]; full: boolean }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [chosen, setChosen] = useState<string[]>(assistants.length === 1 ? [assistants[0].id] : []);
  const [perms, setPerms] = useState<Perm[]>(["knowledge", "inbox"]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [link, setLink] = useState<{ url: string; email: string } | null>(null);

  const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const { invite } = await api<{ invite: { url: string } }>("/api/clients", { method: "POST", json: { email, assistantIds: chosen, permissions: perms } });
      setLink({ url: invite.url, email });
      setEmail("");
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (!assistants.length)
    return <Card className="p-5 text-sm text-slate-500">Create an assistant first, then invite the client it&apos;s for.</Card>;

  return (
    <Card className="p-5">
      <h2 className="font-semibold flex items-center gap-2"><UserPlus size={17} /> Invite a client</h2>
      <p className="text-sm text-slate-500 mt-0.5">You&apos;ll get a link to send them. It works once and expires in 7 days.</p>

      {link && (
        <LinkBox
          title={`Invite link for ${link.email}`}
          note="Copy it now and send it by email or WhatsApp. For security it won't be shown again."
          url={link.url}
        />
      )}

      <form onSubmit={submit} className="mt-4 space-y-4">
        <label className="block max-w-md">
          <Label>Client&apos;s email</Label>
          <Input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="owner@clientbusiness.com" />
        </label>
        <fieldset>
          <legend className="text-sm font-medium text-slate-800 mb-1.5">Assistants they can see</legend>
          <div className="flex flex-wrap gap-2">
            {assistants.map((a) => (
              <label key={a.id} className="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-3 min-h-11 sm:min-h-9 text-sm cursor-pointer has-[:checked]:border-brand-500 has-[:checked]:bg-brand-50">
                <input type="checkbox" className="h-4 w-4 accent-brand-600" checked={chosen.includes(a.id)} onChange={() => setChosen(toggle(chosen, a.id))} />
                {a.name}
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend className="text-sm font-medium text-slate-800 mb-1.5">What they can do</legend>
          <div className="space-y-2">
            {PERMS.map((p) => (
              <label key={p.id} className="flex items-start gap-2 text-sm cursor-pointer">
                <input type="checkbox" className="h-4 w-4 mt-0.5 accent-brand-600" checked={perms.includes(p.id)} onChange={() => setPerms(toggle(perms, p.id))} />
                <span>
                  <span className="font-medium">{p.label}</span>
                  <span className="block text-xs text-slate-500">{p.hint}</span>
                </span>
              </label>
            ))}
          </div>
          <p className="text-xs text-slate-500 mt-2">Clients can never change settings, branding, the embed code, WhatsApp setup or billing.</p>
        </fieldset>
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
        {full && <Badge tone="amber">All client logins are in use. Inviting an existing client still works.</Badge>}
        <div>
          <Button type="submit" disabled={busy || !email || !chosen.length || !perms.length}>
            {busy ? "Creating link…" : "Create invite link"}
          </Button>
        </div>
      </form>
    </Card>
  );
}

/** A one-time link with a copy button (invite or password reset). */
function LinkBox({ title, note, url }: { title: string; note: string; url: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 p-4">
      <p className="text-sm font-medium text-emerald-900 flex items-center gap-1.5"><Link2 size={15} /> {title}</p>
      <p className="text-xs text-emerald-800 mt-0.5">{note}</p>
      <div className="mt-2 flex gap-2">
        <Input readOnly value={url} onFocus={(e) => e.currentTarget.select()} aria-label={title} className="font-mono text-xs" />
        <Button
          type="button"
          variant="secondary"
          onClick={async () => {
            await navigator.clipboard.writeText(url);
            setCopied(true);
          }}
        >
          {copied ? <Check size={15} /> : <Copy size={15} />} {copied ? "Copied" : "Copy"}
        </Button>
      </div>
    </div>
  );
}
