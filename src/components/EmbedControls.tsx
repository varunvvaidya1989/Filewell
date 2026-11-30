"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Copy, ExternalLink, RefreshCw } from "lucide-react";
import { api } from "@/lib/client";
import { Button, Card } from "./ui";
import { ShareKit } from "./ShareKit";

function CopyBlock({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div>
      <div className="flex items-center justify-between mb-1.5">
        <span className="text-sm font-medium">{label}</span>
        <button
          onClick={async () => {
            await navigator.clipboard.writeText(value);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }}
          className="flex items-center gap-1 min-h-11 sm:min-h-7 px-1 text-xs text-slate-600 hover:text-slate-900"
          aria-label={`Copy ${label}`}
        >
          {copied ? <Check size={13} /> : <Copy size={13} />} {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <pre className="rounded-lg bg-slate-950 text-slate-100 text-xs p-3 overflow-x-auto whitespace-pre-wrap break-all">{value}</pre>
    </div>
  );
}

export function EmbedControls(props: {
  assistantId: string;
  publicKey: string;
  enabled: boolean;
  appUrl: string;
  brandColor: string;
  app: { characterName: string; brand: string; iconVersion: string; language: string };
}) {
  const router = useRouter();
  const [enabled, setEnabled] = useState(props.enabled);
  const [key, setKey] = useState(props.publicKey);
  const shareUrl = `${props.appUrl}/widget/${key}`;
  const script = `<script src="${props.appUrl}/embed.js" data-key="${key}" data-color="${props.brandColor}" async></script>`;
  const iframe = `<iframe src="${shareUrl}" style="width:100%;height:600px;border:0;border-radius:12px" allow="clipboard-write"></iframe>`;

  async function toggle() {
    const next = !enabled;
    await api(`/api/assistants/${props.assistantId}`, { method: "PATCH", json: { widget_enabled: next } });
    setEnabled(next);
    router.refresh();
  }

  async function rotate() {
    if (!confirm("Rotate the public key? Existing embeds, share links, installed apps and printed QR codes will stop working.")) return;
    const r = await api<{ public_key: string }>(`/api/assistants/${props.assistantId}/rotate-key`, { method: "POST" });
    setKey(r.public_key);
  }

  return (
    <div className="p-4 sm:p-8 max-w-4xl w-full mx-auto space-y-6">
      <Card className="p-5 flex items-center justify-between gap-4 flex-wrap">
        <div>
          <h2 className="font-semibold">Public widget</h2>
          <p className="text-sm text-slate-500">{enabled ? "Live — anyone with the link or embed can chat." : "Disabled — embeds and share links return “not available”."}</p>
        </div>
        <button
          onClick={toggle}
          role="switch"
          aria-checked={enabled}
          aria-label="Public widget"
          className={`relative h-6 w-11 rounded-full transition-colors duration-200 outline-offset-4 before:absolute before:-inset-2.5 before:content-[""] ${enabled ? "bg-brand-600" : "bg-slate-400"}`}
        >
          <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition ${enabled ? "left-[22px]" : "left-0.5"}`} />
        </button>
      </Card>

      <Card className="p-5 space-y-5">
        <div>
          <h2 className="font-semibold">Chat bubble (recommended)</h2>
          <p className="text-sm text-slate-500">Paste before <code>&lt;/body&gt;</code> on any website. Add <code>data-position=&quot;left&quot;</code> to move it.</p>
        </div>
        <CopyBlock label="Script tag" value={script} />
        <CopyBlock label="Inline iframe" value={iframe} />
        <div>
          <CopyBlock label="Shareable link" value={shareUrl} />
          <a href={shareUrl} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1 min-h-11 sm:min-h-7 text-sm text-brand-700 underline underline-offset-2">
            Open hosted chat <ExternalLink size={13} />
          </a>
        </div>
      </Card>

      <ShareKit publicKey={key} shareUrl={shareUrl} enabled={enabled} {...props.app} />

      <Card className="p-5 flex items-center justify-between gap-4 flex-wrap">
        <div>
          <h2 className="font-semibold">Public key</h2>
          <p className="text-xs text-slate-500 font-mono mt-1 break-all">{key}</p>
        </div>
        <Button variant="secondary" onClick={rotate}><RefreshCw size={14} /> Rotate key</Button>
      </Card>
    </div>
  );
}
