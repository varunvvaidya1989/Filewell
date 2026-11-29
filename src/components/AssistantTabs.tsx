"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cx } from "./ui";

export function AssistantTabs({ id }: { id: string }) {
  const path = usePathname();
  const base = `/app/a/${id}`;
  const tabs = [
    { href: base, label: "Chat" },
    { href: `${base}/knowledge`, label: "Knowledge" },
    { href: `${base}/settings`, label: "Persona & brand" },
    { href: `${base}/embed`, label: "Embed & share" },
    { href: `${base}/whatsapp`, label: "WhatsApp" },
    { href: `${base}/conversations`, label: "Inbox" },
  ];
  return (
    <nav className="flex gap-1 overflow-x-auto -mb-px">
      {tabs.map((t) => {
        const active = t.href === base ? path === base : path.startsWith(t.href);
        return (
          <Link
            key={t.href}
            href={t.href}
            className={cx(
              "whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-medium transition",
              active ? "border-brand-600 text-brand-700" : "border-transparent text-slate-500 hover:text-slate-800",
            )}
          >
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}
