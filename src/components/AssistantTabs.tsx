"use client";
import { useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { BookOpen, CalendarDays, Inbox, MessageCircle, Palette, Share2, Zap, type LucideIcon } from "lucide-react";
import { cx } from "./ui";

type Allowed = { playground: boolean; knowledge: boolean; inbox: boolean; manage: boolean };
type Page = { path: string; label: string; need: keyof Allowed };
type Section = { label: string; icon: LucideIcon; group: "use" | "setup"; pages: Page[] };

/**
 * The assistant's sections. Day-to-day work comes first (try it, answer customers, see appointments),
 * then the set-up sections. A section with more than one page shows its pages as sub-tabs, so
 * related pages sit together: bookings next to the booking setup, the widget next to WhatsApp.
 * Paths are unchanged from the old flat tabs, so existing links keep working.
 */
const SECTIONS: Section[] = [
  { label: "Try it", icon: MessageCircle, group: "use", pages: [{ path: "", label: "Try it", need: "playground" }] },
  {
    label: "Inbox",
    icon: Inbox,
    group: "use",
    pages: [
      { path: "/conversations", label: "Conversations", need: "inbox" },
      { path: "/leads", label: "Leads & callbacks", need: "inbox" },
    ],
  },
  {
    label: "Appointments",
    icon: CalendarDays,
    group: "use",
    pages: [
      { path: "/bookings", label: "Bookings", need: "inbox" },
      { path: "/scheduler", label: "Setup", need: "manage" },
    ],
  },
  { label: "Knowledge", icon: BookOpen, group: "setup", pages: [{ path: "/knowledge", label: "Knowledge", need: "knowledge" }] },
  { label: "Persona & look", icon: Palette, group: "setup", pages: [{ path: "/settings", label: "Persona & look", need: "manage" }] },
  {
    label: "Actions",
    icon: Zap,
    group: "setup",
    pages: [
      { path: "/actions", label: "Mode & playbook", need: "manage" },
      { path: "/records", label: "Google Sheets", need: "manage" },
      { path: "/integrations", label: "Integrations", need: "manage" },
    ],
  },
  {
    label: "Channels",
    icon: Share2,
    group: "setup",
    pages: [
      { path: "/embed", label: "Website widget", need: "manage" },
      { path: "/whatsapp", label: "WhatsApp", need: "manage" },
    ],
  },
];

function Count({ n }: { n: number }) {
  if (n <= 0) return null;
  return (
    <span className="ml-1.5 rounded-full bg-red-600 text-white px-1.5 text-[11px] leading-4" aria-label={`${n} need a reply`}>
      {n}
    </span>
  );
}

export function AssistantTabs({ id, allowed, needsReply = 0 }: { id: string; allowed: Allowed; needsReply?: number }) {
  const path = usePathname();
  const base = `/app/a/${id}`;
  const isActive = (p: Page) => (p.path === "" ? path === base : path === base + p.path || path.startsWith(`${base}${p.path}/`));

  const sections = SECTIONS.map((s) => ({ ...s, pages: s.pages.filter((p) => allowed[p.need]) })).filter((s) => s.pages.length);
  const current = sections.find((s) => s.pages.some(isActive));
  const showDivider = sections.some((s) => s.group === "use") && sections.some((s) => s.group === "setup");

  // On narrow screens the section row scrolls sideways: keep the current section in view.
  const activeRef = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [current?.label]);

  return (
    <>
      <nav className="flex items-stretch gap-1 overflow-x-auto -mb-px" aria-label="Assistant sections">
        {sections.map((s, i) => {
          const active = s === current;
          const Icon = s.icon;
          return (
            <span key={s.label} className="flex items-stretch">
              {showDivider && s.group === "setup" && sections[i - 1]?.group === "use" && (
                <span className="mx-2 my-3 w-px bg-slate-200" aria-hidden />
              )}
              <Link
                href={base + s.pages[0].path}
                ref={active ? activeRef : undefined}
                aria-current={active ? "page" : undefined}
                className={cx(
                  "inline-flex items-center gap-1.5 whitespace-nowrap border-b-2 px-3 py-3 text-sm font-medium transition-colors duration-200",
                  active ? "border-brand-600 text-brand-700" : "border-transparent text-slate-500 hover:text-slate-800",
                )}
              >
                <Icon size={15} aria-hidden className={active ? "text-brand-600" : "text-slate-400"} />
                {s.label}
                {s.label === "Inbox" && <Count n={needsReply} />}
              </Link>
            </span>
          );
        })}
      </nav>
      {current && current.pages.length > 1 && (
        <nav className="flex gap-1.5 overflow-x-auto border-t border-slate-100 py-2" aria-label={`${current.label} pages`}>
          {current.pages.map((p) => {
            const active = isActive(p);
            return (
              <Link
                key={p.path}
                href={base + p.path}
                aria-current={active ? "page" : undefined}
                className={cx(
                  "inline-flex items-center whitespace-nowrap rounded-full px-3 min-h-11 sm:min-h-8 text-sm transition-colors duration-200",
                  active ? "bg-brand-50 text-brand-700 font-medium ring-1 ring-brand-200" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900",
                )}
              >
                {p.label}
                {p.path === "/conversations" && <Count n={needsReply} />}
              </Link>
            );
          })}
        </nav>
      )}
    </>
  );
}
