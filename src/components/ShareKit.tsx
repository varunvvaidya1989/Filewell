"use client";
import { useEffect, useState } from "react";
import { Check, Copy, Download, Mail, MessageSquare, Printer, QrCode, Share2, Smartphone } from "lucide-react";
import { LOCALES, WIDGET_LOCALES } from "@/lib/i18n/widget";
import { Button, Card, Textarea } from "./ui";

/** Everything a business needs to get customers onto the installable app: QR, poster, share links. */
export function ShareKit(props: {
  publicKey: string;
  shareUrl: string;
  enabled: boolean;
  characterName: string;
  brand: string;
  iconVersion: string;
  language: string;
}) {
  const base = `/widget/${encodeURIComponent(props.publicKey)}`;
  const [message, setMessage] = useState(`Chat with ${props.characterName} from ${props.brand}. Ask us anything, any time: ${props.shareUrl}`);
  const [posterLang, setPosterLang] = useState(props.language === "auto" ? "en" : props.language);
  const [copied, setCopied] = useState(false);
  const [canShare, setCanShare] = useState(false);
  useEffect(() => setCanShare("share" in navigator), []);
  const enc = encodeURIComponent;

  const linkBtn =
    "inline-flex items-center justify-center gap-2 rounded-lg px-3.5 py-2 min-h-11 sm:min-h-9 text-sm font-medium border border-slate-200 bg-white text-slate-800 hover:bg-slate-50 shadow-sm";

  return (
    <Card className="p-5 space-y-5">
      <div className="flex items-start gap-4">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={`${base}/app-icon/192?v=${props.iconVersion}`} alt="" className="h-16 w-16 rounded-2xl shadow-sm shrink-0" />
        <div>
          <h2 className="font-semibold flex items-center gap-2">
            <Smartphone size={17} /> App and share kit
          </h2>
          <p className="text-sm text-slate-500 mt-0.5">
            The shareable link is also an app. Customers open it and tap <span className="font-medium">Install</span> (Android, Chrome, Edge) or{" "}
            <span className="font-medium">Share → Add to Home Screen</span> (iPhone) to put <span className="font-medium">{props.characterName}</span> on their home
            screen with this icon. No app store needed.
          </p>
        </div>
      </div>

      {!props.enabled ? (
        <p className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-3 py-2">Turn on the public widget above to share the app.</p>
      ) : (
        <>
          <div className="grid sm:grid-cols-[160px_1fr] gap-5 items-start">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`${base}/qr?format=svg`} alt={`QR code for ${props.shareUrl}`} className="w-40 h-40 rounded-lg border border-slate-200 bg-white" />
            <div className="space-y-3">
              <div className="flex flex-wrap gap-2">
                <a className={linkBtn} href={`${base}/qr?format=png&download=1`}>
                  <QrCode size={15} /> Download QR (PNG)
                </a>
                <a className={linkBtn} href={`${base}/qr?format=svg&download=1`}>
                  <Download size={15} /> QR for printing (SVG)
                </a>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <label className="text-sm text-slate-700" htmlFor="poster-lang">
                  Poster language
                </label>
                <select
                  id="poster-lang"
                  value={posterLang}
                  onChange={(e) => setPosterLang(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-3 min-h-11 sm:min-h-9 text-base sm:text-sm"
                >
                  {LOCALES.map((l) => (
                    <option key={l} value={l}>
                      {WIDGET_LOCALES[l].label}
                      {l !== "en" ? ` · ${WIDGET_LOCALES[l].native}` : ""}
                    </option>
                  ))}
                </select>
                <a className={linkBtn} href={`${base}/poster?lang=${posterLang}`} target="_blank" rel="noreferrer">
                  <Printer size={15} /> Open printable poster
                </a>
              </div>
              <p className="text-xs text-slate-500">Put the poster or QR code on the counter, at reception, on menus or on visiting cards.</p>
            </div>
          </div>

          <div>
            <label className="block">
              <span className="text-sm font-medium text-slate-800">Message to share</span>
              <Textarea rows={2} value={message} maxLength={500} onChange={(e) => setMessage(e.target.value)} className="mt-1.5" />
            </label>
            <div className="mt-2 flex flex-wrap gap-2">
              <a className={linkBtn} href={`https://wa.me/?text=${enc(message)}`} target="_blank" rel="noreferrer">
                <MessageSquare size={15} /> WhatsApp
              </a>
              <a className={linkBtn} href={`sms:?&body=${enc(message)}`}>
                <MessageSquare size={15} /> SMS
              </a>
              <a className={linkBtn} href={`mailto:?subject=${enc(`Chat with ${props.characterName} from ${props.brand}`)}&body=${enc(message)}`}>
                <Mail size={15} /> Email
              </a>
              {canShare && (
                <Button variant="secondary" onClick={() => navigator.share({ title: `${props.characterName} · ${props.brand}`, text: message }).catch(() => {})}>
                  <Share2 size={15} /> Share…
                </Button>
              )}
              <Button
                variant="secondary"
                onClick={async () => {
                  await navigator.clipboard.writeText(message);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1500);
                }}
              >
                {copied ? <Check size={15} /> : <Copy size={15} />} {copied ? "Copied" : "Copy"}
              </Button>
            </div>
          </div>
        </>
      )}
    </Card>
  );
}
