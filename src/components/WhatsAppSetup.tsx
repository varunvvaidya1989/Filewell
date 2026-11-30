"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Check, Copy, ExternalLink, Lock, Send } from "lucide-react";
import { api } from "@/lib/client";
import { Badge, Button, ButtonLink, Card, Input, Label, fmtDate } from "./ui";

type Status = {
  connected: boolean;
  enabled: boolean;
  phoneNumberId: string;
  displayNumber: string;
  webhookUrl: string | null;
  verifyToken: string | null;
  verifiedAt: number | null;
  lastInboundAt: number | null;
  lastError: string | null;
  conversations: number;
};

function Copyable({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div>
      <div className="text-xs font-medium text-slate-600 mb-1">{label}</div>
      <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
        <code className="flex-1 text-xs break-all">{value}</code>
        <button
          type="button"
          onClick={async () => {
            await navigator.clipboard.writeText(value);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }}
          className="h-11 w-11 sm:h-8 sm:w-8 flex items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900 shrink-0"
          aria-label={`Copy ${label}`}
        >
          {copied ? <Check size={15} /> : <Copy size={15} />}
        </button>
      </div>
    </div>
  );
}

const WaIcon = ({ size = 20 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden>
    <path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2.05 22l5.25-1.38a9.9 9.9 0 0 0 4.74 1.21h.01c5.46 0 9.91-4.45 9.91-9.91A9.85 9.85 0 0 0 12.04 2Zm5.8 14.03c-.25.69-1.44 1.32-1.98 1.36-.51.04-.99.24-3.33-.69-2.82-1.11-4.6-4-4.74-4.18-.14-.19-1.13-1.5-1.13-2.87 0-1.36.71-2.03.97-2.31.25-.28.55-.35.73-.35l.53.01c.17.01.4-.06.62.48.23.55.78 1.91.85 2.05.07.14.12.3.02.48-.09.19-.14.3-.28.46-.14.16-.29.36-.42.49-.14.14-.28.29-.12.57.16.28.72 1.19 1.55 1.92 1.06.95 1.96 1.24 2.24 1.38.28.14.44.12.6-.07.17-.19.7-.81.88-1.09.19-.28.37-.23.62-.14.25.09 1.6.76 1.88.9.28.14.46.21.53.32.07.12.07.67-.18 1.36Z" />
  </svg>
);

export function WhatsAppSetup({ assistantId, characterName, status, allowed }: { assistantId: string; characterName: string; status: Status; allowed: boolean }) {
  const router = useRouter();
  const [f, setF] = useState({ phone_number_id: status.phoneNumberId, display_number: status.displayNumber, access_token: "", app_secret: "" });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [testTo, setTestTo] = useState("");
  const base = `/api/assistants/${assistantId}/whatsapp`;

  async function run(fn: () => Promise<unknown>, ok: string) {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
      setMsg({ ok: true, text: ok });
      router.refresh();
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    }
    setBusy(false);
  }

  if (!allowed)
    return (
      <div className="p-4 sm:p-8 max-w-3xl w-full mx-auto">
        <Card className="p-8 text-center">
          <div className="mx-auto h-12 w-12 rounded-full bg-emerald-50 text-emerald-700 flex items-center justify-center">
            <WaIcon size={24} />
          </div>
          <h2 className="mt-4 text-lg font-semibold">Put {characterName} on WhatsApp</h2>
          <p className="text-sm text-slate-500 mt-1 max-w-md mx-auto">
            Answer customers on your client&apos;s WhatsApp Business number with the same knowledge base and personality. Available on the Growth and Agency plans.
          </p>
          <ButtonLink href="/app/billing" className="mt-5">
            <Lock size={14} /> Upgrade to unlock WhatsApp
          </ButtonLink>
        </Card>
      </div>
    );

  const digits = status.displayNumber.replace(/[^\d]/g, "");

  return (
    <div className="p-4 sm:p-8 max-w-4xl w-full mx-auto space-y-6">
      {status.connected && (
        <Card className="p-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="h-10 w-10 rounded-full bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
                <WaIcon />
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="font-semibold">WhatsApp {status.displayNumber || status.phoneNumberId}</h2>
                  {!status.enabled ? (
                    <Badge tone="slate">Paused</Badge>
                  ) : status.verifiedAt ? (
                    <Badge tone="green">Live</Badge>
                  ) : (
                    <Badge tone="amber">Waiting for first message</Badge>
                  )}
                </div>
                <p className="text-sm text-slate-500 mt-0.5">
                  {status.lastInboundAt ? `Last message ${fmtDate(status.lastInboundAt)} · ` : ""}
                  {status.conversations} conversation{status.conversations === 1 ? "" : "s"} ·{" "}
                  <Link href={`/app/a/${assistantId}/conversations?source=whatsapp`} className="text-brand-700 underline underline-offset-2">
                    open inbox
                  </Link>
                </p>
                {status.lastError && <p className="text-sm text-red-600 mt-1">Last error: {status.lastError}</p>}
              </div>
            </div>
            <div className="flex gap-2">
              <Button variant="secondary" disabled={busy} onClick={() => run(() => api(base, { method: "PATCH", json: { enabled: !status.enabled } }), status.enabled ? "Paused" : "Resumed")}>
                {status.enabled ? "Pause" : "Resume"}
              </Button>
              {digits && (
                <a href={`https://wa.me/${digits}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3.5 py-2 text-sm font-medium hover:bg-slate-50">
                  wa.me link <ExternalLink size={13} />
                </a>
              )}
            </div>
          </div>
        </Card>
      )}

      <Card className="p-5">
        <h2 className="font-semibold">{status.connected ? "Connection settings" : `Connect ${characterName} to WhatsApp`}</h2>
        <p className="text-sm text-slate-500 mt-0.5">
          Uses Meta&apos;s official WhatsApp Cloud API with your client&apos;s own WhatsApp Business number. Meta bills conversations to their account.
        </p>

        <ol className="mt-5 space-y-3 text-sm text-slate-700 list-decimal pl-5">
          <li>
            At{" "}
            <a href="https://developers.facebook.com/apps" target="_blank" rel="noreferrer" className="text-brand-700 underline underline-offset-2">
              developers.facebook.com
            </a>{" "}
            create an app (type <b>Business</b>) and add the <b>WhatsApp</b> product.
          </li>
          <li>
            In <b>WhatsApp → API Setup</b>, add the client&apos;s business phone number (or use Meta&apos;s test number) and copy its <b>Phone number ID</b>.
          </li>
          <li>
            Create a permanent token: <b>Business Settings → System users</b> → add a system user, assign the app, and generate a token with{" "}
            <code className="text-xs">whatsapp_business_messaging</code> and <code className="text-xs">whatsapp_business_management</code>.
          </li>
          <li>
            Copy the <b>App secret</b> from <b>App settings → Basic</b>.
          </li>
          <li>Paste them below and save. You&apos;ll get a webhook URL and verify token.</li>
          <li>
            In <b>WhatsApp → Configuration → Webhook</b>, paste the URL and token, click <b>Verify and save</b>, then subscribe to the <b>messages</b> field.
          </li>
          <li>Send a WhatsApp message to the number — {characterName} replies within seconds.</li>
        </ol>

        <form
          className="mt-6 space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            run(
              () => api(base, { method: "PUT", json: { ...f, access_token: f.access_token || undefined, app_secret: f.app_secret || undefined } }),
              status.connected ? "Saved" : "Connected — now set up the webhook in Meta (step 6)",
            ).then(() => setF((s) => ({ ...s, access_token: "", app_secret: "" })));
          }}
        >
          <div className="grid sm:grid-cols-2 gap-4">
            <label className="block">
              <Label hint="From WhatsApp → API Setup (a long number).">Phone number ID</Label>
              <Input required value={f.phone_number_id} onChange={(e) => setF({ ...f, phone_number_id: e.target.value })} placeholder="109876543210987" inputMode="numeric" />
            </label>
            <label className="block">
              <Label hint="Shown to you and used for the wa.me link.">WhatsApp number</Label>
              <Input value={f.display_number} onChange={(e) => setF({ ...f, display_number: e.target.value })} placeholder="+91 98765 43210" />
            </label>
            <label className="block">
              <Label hint={status.connected ? "Leave blank to keep the saved token." : "Permanent system-user token. Stored encrypted."}>Access token</Label>
              <Input type="password" autoComplete="off" required={!status.connected} value={f.access_token} onChange={(e) => setF({ ...f, access_token: e.target.value })} placeholder={status.connected ? "•••••••• saved" : "EAAG…"} />
            </label>
            <label className="block">
              <Label hint={status.connected ? "Leave blank to keep the saved secret." : "Used to verify webhooks really come from Meta."}>App secret</Label>
              <Input type="password" autoComplete="off" required={!status.connected} value={f.app_secret} onChange={(e) => setF({ ...f, app_secret: e.target.value })} placeholder={status.connected ? "•••••••• saved" : "32 characters"} />
            </label>
          </div>
          <div className="flex items-center gap-3 flex-wrap">
            <Button type="submit" disabled={busy}>{status.connected ? "Save changes" : "Connect WhatsApp"}</Button>
            {status.connected && (
              <Button
                type="button"
                variant="danger"
                disabled={busy}
                onClick={() => confirm("Disconnect WhatsApp? The assistant will stop replying on this number.") && run(() => api(base, { method: "DELETE" }), "Disconnected")}
              >
                Disconnect
              </Button>
            )}
          </div>
          {msg && <p className={`text-sm ${msg.ok ? "text-emerald-700" : "text-red-600"}`}>{msg.text}</p>}
        </form>
      </Card>

      {status.connected && status.webhookUrl && status.verifyToken && (
        <Card className="p-5 space-y-4">
          <div>
            <h2 className="font-semibold">Webhook for Meta</h2>
            <p className="text-sm text-slate-500 mt-0.5">Paste these in WhatsApp → Configuration → Webhook, then subscribe to <b>messages</b>.</p>
          </div>
          <Copyable label="Callback URL" value={status.webhookUrl} />
          <Copyable label="Verify token" value={status.verifyToken} />
          {status.webhookUrl.startsWith("http://localhost") && (
            <p className="text-xs text-amber-700">Meta can&apos;t reach localhost. Deploy, or expose port 3000 with a tunnel (e.g. ngrok) and set APP_URL to it.</p>
          )}
        </Card>
      )}

      {status.connected && (
        <Card className="p-5">
          <h2 className="font-semibold">Send a test message</h2>
          <p className="text-sm text-slate-500 mt-0.5">
            Sends Meta&apos;s pre-approved <code className="text-xs">hello_world</code> template, to check the number and token. With Meta&apos;s test number, the recipient must be on its allowed list.
          </p>
          <form
            className="mt-3 flex flex-col sm:flex-row gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              run(() => api(`${base}/test`, { method: "POST", json: { to: testTo } }), "Test message sent — check WhatsApp");
            }}
          >
            <Input value={testTo} onChange={(e) => setTestTo(e.target.value)} placeholder="919876543210 (with country code)" required />
            <Button type="submit" variant="secondary" disabled={busy} className="whitespace-nowrap">
              <Send size={14} /> Send test
            </Button>
          </form>
        </Card>
      )}
    </div>
  );
}
