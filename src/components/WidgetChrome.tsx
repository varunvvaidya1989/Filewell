"use client";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { headerColors, type WidgetTheme } from "@/lib/widget-theme";
import { cx } from "./ui";

/**
 * The branded parts of the chat widget, shared by the live widget and the settings preview so the
 * preview is exactly what visitors see: the header (with the company logo when there is one) and
 * the splash screen that plays when the chat opens.
 */

type Brand = {
  theme: WidgetTheme;
  color: string;
  /** Company logo URL (or data: URI in the settings preview). */
  logo: string | null;
  brand: string;
  characterName: string;
  avatar: string;
};

/** A logo that reads on any header: on a coloured header it sits on a white chip. */
function LogoMark({ src, onColor, className }: { src: string; onColor: boolean; className?: string }) {
  return (
    <span className={cx("inline-flex items-center shrink-0", onColor && "rounded-lg bg-white px-2 py-1 shadow-sm", className)}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt="" className="h-7 max-w-[132px] w-auto object-contain" />
    </span>
  );
}

export function WidgetHeader(
  props: Brand & {
    role: string;
    aiLabel: string;
    /** Header buttons (WhatsApp, install, new chat). */
    actions?: ReactNode;
  },
) {
  const h = headerColors(props.theme, props.color);
  const subtitle = `${props.role ? `${props.role[0].toUpperCase()}${props.role.slice(1)}` : ""}`;
  const identity = (size: "sm" | "md") => (
    <div className="flex items-center gap-2.5 min-w-0 flex-1">
      <span className="relative shrink-0">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={props.avatar}
          alt=""
          className={cx("rounded-full object-cover bg-white", size === "md" ? "h-10 w-10" : "h-8 w-8", h.light ? "ring-1 ring-slate-200" : "ring-2 ring-white/40")}
        />
        <span className="absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full bg-emerald-400 ring-2" style={{ ["--tw-ring-color" as string]: h.light ? "#ffffff" : props.color }} />
      </span>
      <div className="min-w-0">
        <h1 className="text-sm font-semibold truncate flex items-center gap-1.5">
          {props.characterName}
          <span
            className={cx("rounded px-1 py-px text-[10px] font-semibold uppercase tracking-wide", h.light ? "text-white" : "ring-1 ring-current/40")}
            style={h.light ? { background: props.color } : undefined}
            title={props.aiLabel}
          >
            AI
          </span>
        </h1>
        <div className={cx("text-xs truncate", h.light ? "text-slate-600" : "opacity-90")}>
          {props.logo ? subtitle || props.aiLabel : [subtitle, props.brand].filter(Boolean).join(" · ")}
        </div>
      </div>
    </div>
  );

  return (
    <header
      className={cx("shrink-0", h.light && "border-b border-slate-200", h.light ? "[&_.hh-act:hover]:bg-slate-100" : "[&_.hh-act:hover]:bg-white/15")}
      style={{ background: h.background, color: h.color }}
    >
      {props.logo ? (
        <>
          {/* Brand bar: the company's logo, then who you're talking to. */}
          <div className="flex items-center gap-2 pl-4 pr-1.5 pt-2.5">
            <LogoMark src={props.logo} onColor={!h.light} />
            <span className="sr-only">{props.brand}</span>
            <div className="flex-1" />
            <div className="flex items-center">{props.actions}</div>
          </div>
          <div className="px-4 pb-3 pt-2">{identity("sm")}</div>
          {h.light && <div className="h-0.5" style={{ background: props.theme.header === "light" && props.theme.accent ? `linear-gradient(90deg, ${props.color}, ${props.theme.accent})` : props.color }} />}
        </>
      ) : (
        <div className="flex items-center gap-1 pl-4 pr-1.5 py-3">
          {identity("md")}
          <div className="flex items-center">{props.actions}</div>
        </div>
      )}
    </header>
  );
}

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("") || "•";

/**
 * The splash screen: the company logo settles in over the brand colours, a thin bar fills, then the
 * screen fades to reveal the chat. `state`: hidden (not shown), in (showing), out (fading away).
 */
export function Splash(props: Brand & { state: "hidden" | "in" | "out"; subtitle: string; footer?: string | null }) {
  if (props.state === "hidden") return null;
  const h = headerColors(props.theme, props.color);
  const fg = h.color;
  return (
    <div
      className="hh-splash absolute inset-0 z-50 flex flex-col items-center justify-center px-8 text-center"
      data-state={props.state}
      style={{ background: h.light ? `radial-gradient(120% 80% at 50% 0%, ${props.color}1f 0%, #ffffff 60%), #ffffff` : h.background, color: fg }}
      aria-hidden
    >
      <div className="hh-splash-logo">
        {props.logo ? (
          <span className={cx("inline-flex items-center justify-center", !h.light && "rounded-3xl bg-white p-5 shadow-2xl shadow-black/20")}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={props.logo} alt="" className="max-h-20 max-w-[200px] w-auto object-contain" />
          </span>
        ) : (
          <span
            className="inline-flex h-20 w-20 items-center justify-center rounded-3xl text-2xl font-bold shadow-xl"
            style={h.light ? { background: props.color, color: "#fff" } : { background: "#ffffff", color: props.color }}
          >
            {initials(props.brand)}
          </span>
        )}
      </div>
      <div className="hh-splash-text mt-5">
        <p className="text-lg font-semibold tracking-tight">{props.brand}</p>
        <p className={cx("mt-1 text-sm", h.light ? "text-slate-600" : "opacity-85")}>{props.subtitle}</p>
      </div>
      <div className="mt-6 h-1 w-28 overflow-hidden rounded-full" style={{ background: h.light ? `${props.color}26` : "rgba(255,255,255,.25)" }}>
        <div className="hh-splash-bar h-full w-full rounded-full" style={{ background: h.light ? props.color : "#ffffff" }} />
      </div>
      {props.footer && <p className={cx("absolute bottom-4 text-[11px]", h.light ? "text-slate-500" : "opacity-75")}>{props.footer}</p>}
    </div>
  );
}

const SHOW_MS = 1150;
const FADE_MS = 340;

/**
 * Plays the splash once. On the share link it plays on load; inside a website it waits for the
 * embed script's "opened" message, because the chat loads hidden before the visitor opens it.
 */
export function useSplash(enabled: boolean): { state: "hidden" | "in" | "out"; play: () => void } {
  const [state, setState] = useState<"hidden" | "in" | "out">("hidden");
  const played = useRef(false);
  // Restarting the splash bumps `run`, so each play gets fresh timers.
  const [run, setRun] = useState(0);
  const play = useCallback(() => {
    setState("in");
    setRun((r) => r + 1);
  }, []);

  // Each stage schedules the next one. Kept per stage (not in play()) so that an effect cleanup,
  // such as React running effects twice in development, can never leave the splash stuck on screen.
  useEffect(() => {
    if (state === "hidden") return;
    const t = window.setTimeout(() => setState(state === "in" ? "out" : "hidden"), state === "in" ? SHOW_MS : FADE_MS);
    return () => clearTimeout(t);
  }, [state, run]);

  useEffect(() => {
    if (!enabled) return;
    const embedded = window.self !== window.top || new URLSearchParams(location.search).has("embed");
    const once = () => {
      if (played.current) return;
      played.current = true;
      play();
    };
    if (!embedded) once();
    const onMessage = (e: MessageEvent) => {
      if (e.source === window.parent && e.data && typeof e.data === "object" && (e.data as { type?: string }).type === "helphai:open") once();
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [enabled, play]);
  return { state, play };
}
