"use client";
import { useEffect, useState } from "react";
import { Download, RotateCcw, Share, X } from "lucide-react";
import { ChatPanel, type UIMessage } from "./ChatPanel";
import { textOn } from "@/lib/color";
import { fmt, type Locale, type WidgetStrings } from "@/lib/i18n/widget";

/** Chrome/Edge's install prompt event (not in TypeScript's DOM types yet). */
type InstallPromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };

/**
 * Lets visitors install the share link as an app: Android and desktop Chrome/Edge get the
 * browser's install prompt; iPhone and iPad get a "Share → Add to Home Screen" hint.
 * Nothing is offered inside the website pop-up (iframe) or once the app is installed.
 */
function useInstall(publicKey: string) {
  const [prompt, setPrompt] = useState<InstallPromptEvent | null>(null);
  const [ios, setIos] = useState(false);
  useEffect(() => {
    const embedded = window.self !== window.top || new URLSearchParams(location.search).has("embed");
    if (embedded) return;
    const scope = `/widget/${encodeURIComponent(publicKey)}`;
    // Offline screen for the installed app; failures just mean no offline screen.
    navigator.serviceWorker?.register(`${scope}/sw.js`, { scope }).catch(() => {});
    const standalone = matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
    if (standalone) return;
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setPrompt(e as InstallPromptEvent);
    };
    const onInstalled = () => setPrompt(null);
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    setIos(/iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, [publicKey]);
  return { prompt, setPrompt, ios };
}

const store = {
  get(k: string) {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set(k: string, v: string) {
    try {
      localStorage.setItem(k, v);
    } catch {}
  },
  del(k: string) {
    try {
      localStorage.removeItem(k);
    } catch {}
  },
};

export function WidgetChat(props: {
  publicKey: string;
  brand: string;
  characterName: string;
  role: string;
  avatar: string;
  color: string;
  welcome: string;
  showBranding: boolean;
  whatsapp?: string | null;
  locale: Locale;
  strings: WidgetStrings;
}) {
  const s = props.strings;
  const [ready, setReady] = useState(false);
  const [visitorId, setVisitorId] = useState("");
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [initial, setInitial] = useState<UIMessage[]>([]);
  const [key, setKey] = useState(0);
  const convKey = `fw_conv_${props.publicKey}`;
  const install = useInstall(props.publicKey);
  const [iosHint, setIosHint] = useState(false);

  async function onInstall() {
    if (install.prompt) {
      await install.prompt.prompt();
      await install.prompt.userChoice.catch(() => null);
      install.setPrompt(null);
    } else if (install.ios) setIosHint((v) => !v);
  }

  useEffect(() => {
    let v = store.get("fw_visitor");
    if (!v) {
      v = crypto.randomUUID();
      store.set("fw_visitor", v);
    }
    setVisitorId(v);
    const c = store.get(convKey);
    if (!c) {
      setReady(true);
      return;
    }
    fetch(`/api/widget/${props.publicKey}/conversation?visitorId=${v}&conversationId=${c}`)
      .then((r) => r.json())
      .then((d: { messages?: { id: string; role: "user" | "assistant"; content: string; sources: string | null }[] }) => {
        if (d.messages?.length) {
          setConversationId(c);
          setInitial(d.messages.map((m) => ({ ...m, sources: m.sources ? JSON.parse(m.sources) : undefined })));
        }
      })
      .catch(() => {})
      .finally(() => setReady(true));
  }, [convKey, props.publicKey]);

  function reset() {
    store.del(convKey);
    setConversationId(null);
    setInitial([]);
    setKey((k) => k + 1);
  }

  return (
    <main lang={props.locale} className="flex flex-col h-dvh bg-white">
      <header className="flex items-center gap-3 px-4 py-3 shrink-0" style={{ background: props.color, color: textOn(props.color) }}>
        <span className="relative shrink-0">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={props.avatar} alt="" className="h-10 w-10 rounded-full object-cover bg-white ring-2 ring-white/40" />
          <span className="absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full bg-emerald-400 ring-2" style={{ ["--tw-ring-color" as string]: props.color }} />
        </span>
        <div className="flex-1 min-w-0">
          <h1 className="text-sm font-semibold truncate flex items-center gap-1.5">
            {props.characterName}
            <span className="rounded px-1 py-px text-xs font-semibold uppercase tracking-wide ring-1 ring-current/40" title={s.aiAssistant}>AI</span>
          </h1>
          <div className="text-xs truncate">
            {props.role ? `${props.role[0].toUpperCase()}${props.role.slice(1)} · ` : ""}
            {props.brand}
          </div>
        </div>
        {props.whatsapp && (
          <a
            href={`https://wa.me/${props.whatsapp}`}
            target="_blank"
            rel="noreferrer"
            title={fmt(s.whatsapp, { name: props.characterName })}
            aria-label={fmt(s.whatsapp, { name: props.characterName })}
            className="h-11 w-11 flex items-center justify-center rounded-md hover:bg-white/15"
          >
            <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
              <path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2.05 22l5.25-1.38a9.9 9.9 0 0 0 4.74 1.21h.01c5.46 0 9.91-4.45 9.91-9.91A9.85 9.85 0 0 0 12.04 2Zm5.8 14.03c-.25.69-1.44 1.32-1.98 1.36-.51.04-.99.24-3.33-.69-2.82-1.11-4.6-4-4.74-4.18-.14-.19-1.13-1.5-1.13-2.87 0-1.36.71-2.03.97-2.31.25-.28.55-.35.73-.35l.53.01c.17.01.4-.06.62.48.23.55.78 1.91.85 2.05.07.14.12.3.02.48-.09.19-.14.3-.28.46-.14.16-.29.36-.42.49-.14.14-.28.29-.12.57.16.28.72 1.19 1.55 1.92 1.06.95 1.96 1.24 2.24 1.38.28.14.44.12.6-.07.17-.19.7-.81.88-1.09.19-.28.37-.23.62-.14.25.09 1.6.76 1.88.9.28.14.46.21.53.32.07.12.07.67-.18 1.36Z" />
            </svg>
          </a>
        )}
        {(install.prompt || install.ios) && (
          <button onClick={onInstall} title={s.installApp} aria-label={s.installApp} className="h-11 w-11 flex items-center justify-center rounded-md hover:bg-white/15">
            <Download size={17} />
          </button>
        )}
        <button onClick={reset} title={s.startNew} aria-label={s.newConversation} className="h-11 w-11 flex items-center justify-center rounded-md hover:bg-white/15">
          <RotateCcw size={16} />
        </button>
      </header>
      {iosHint && (
        <div role="status" className="flex items-start gap-2 px-4 py-2.5 text-sm bg-slate-50 border-b border-slate-200 text-slate-700">
          <Share size={16} className="mt-0.5 shrink-0" aria-hidden />
          <p className="flex-1">{s.installIos}</p>
          <button onClick={() => setIosHint(false)} aria-label={s.dismiss} className="h-8 w-8 -mr-1 flex items-center justify-center rounded-md hover:bg-slate-200">
            <X size={14} />
          </button>
        </div>
      )}
      <div className="flex-1 min-h-0">
        {ready && visitorId && (
          <ChatPanel
            key={key}
            compact
            endpoint={`/api/widget/${props.publicKey}/chat?lang=${props.locale}`}
            labels={s}
            extraBody={{ visitorId }}
            conversationId={conversationId}
            initialMessages={initial}
            welcome={props.welcome}
            brandColor={props.color}
            character={{ name: props.characterName, avatar: props.avatar }}
            onConversation={(id) => {
              setConversationId(id);
              store.set(convKey, id);
            }}
          />
        )}
      </div>
      {props.showBranding && (
        <a href="/" target="_blank" className="block text-center text-xs text-slate-500 hover:text-slate-700 pb-2 bg-white">
          {s.poweredBy}
        </a>
      )}
    </main>
  );
}
