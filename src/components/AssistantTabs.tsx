"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cx } from "./ui";

type Allowed = { playground: boolean; knowledge: boolean; inbox: boolean; manage: boolean };

export function AssistantTabs({ id, allowed, needsReply = 0 }: { id: string; allowed: Allowed; needsReply?: number }) {
  const path = usePathname();
  const base = `/app/a/${id}`;
  const tabs = [
    { href: base, label: "Chat", show: allowed.playground },
    { href: `${base}/knowledge`, label: "Knowledge", show: allowed.knowledge },
    { href: `${base}/settings`, label: "Persona & brand", show: allowed.manage },
    { href: `${base}/embed`, label: "Embed & share", show: allowed.manage },
    { href: `${base}/whatsapp`, label: "WhatsApp", show: allowed.manage },
    { href: `${base}/conversations`, label: "Inbox", show: allowed.inbox },
    { href: `${base}/leads`, label: "Leads", show: allowed.inbox },
    { href: `${base}/bookings`, label: "Bookings", show: allowed.inbox },
    { href: `${base}/scheduler`, label: "Booking setup", show: allowed.manage },
    { href: `${base}/records`, label: "Records", show: allowed.manage },
    { href: `${base}/integrations`, label: "Integrations", show: allowed.manage },
  ].filter((t) => t.show);
  return (
    <nav className="flex gap-1 overflow-x-auto -mb-px" aria-label="Assistant sections">
      {tabs.map((t) => {
        const active = t.href === base ? path === base : path.startsWith(t.href);
        return (
          <Link
            key={t.href}
            href={t.href}
            className={cx(
              "whitespace-nowrap border-b-2 px-3 py-3 text-sm font-medium transition-colors duration-200",
              active ? "border-brand-600 text-brand-700" : "border-transparent text-slate-500 hover:text-slate-800",
            )}
          >
            {t.label}
            {t.label === "Inbox" && needsReply > 0 && (
              <span className="ml-1.5 rounded-full bg-red-600 text-white px-1.5 text-[11px] leading-4" aria-label={`${needsReply} need a reply`}>{needsReply}</span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}
