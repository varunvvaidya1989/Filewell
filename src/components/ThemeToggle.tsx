"use client";
import { useSyncExternalStore } from "react";
import { Monitor, Moon, Sun } from "lucide-react";
import { applyThemePref, readThemePref, type ThemePref } from "@/lib/theme";
import { cx } from "./ui";

const listeners = new Set<() => void>();
function subscribe(fn: () => void) {
  listeners.add(fn);
  window.addEventListener("storage", fn);
  return () => {
    listeners.delete(fn);
    window.removeEventListener("storage", fn);
  };
}

const OPTIONS: { value: ThemePref; label: string; icon: typeof Sun }[] = [
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
  { value: "system", label: "System", icon: Monitor },
];

/** Light / Dark / System switch. The server renders "System"; the saved choice shows once hydrated. */
export function ThemeToggle({ className }: { className?: string }) {
  const pref = useSyncExternalStore(subscribe, readThemePref, () => "system" as ThemePref);
  const choose = (p: ThemePref) => {
    applyThemePref(p);
    listeners.forEach((fn) => fn());
  };
  return (
    <div role="radiogroup" aria-label="Theme" className={cx("grid grid-cols-3 gap-0.5 rounded-lg bg-slate-100 p-0.5", className)}>
      {OPTIONS.map(({ value, label, icon: Icon }) => {
        const active = pref === value;
        return (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => choose(value)}
            title={value === "system" ? "Match this device's setting" : `${label} theme`}
            className={cx(
              "inline-flex items-center justify-center gap-1.5 rounded-md min-h-11 lg:min-h-8 text-xs font-medium transition-colors duration-200",
              active ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-800",
            )}
          >
            <Icon size={14} aria-hidden /> {label}
          </button>
        );
      })}
    </div>
  );
}
