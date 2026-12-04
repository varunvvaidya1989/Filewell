"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { BarChart3, Bot, CircleUser, CreditCard, LifeBuoy, LogOut, Menu, ShieldCheck, Sparkles, Users, X } from "lucide-react";
import { Logo, Meter, cx } from "./ui";
import { ThemeToggle } from "./ThemeToggle";

export function Sidebar(props: {
  email: string;
  name: string;
  isAdmin: boolean;
  /** Client logins see only their shared assistants and saved prompts. */
  isClient: boolean;
  planName: string;
  paid: boolean;
  usage: { messages: number; messageLimit: number };
  /** Support requests with a HelpHai reply not yet read. */
  supportUnread?: number;
}) {
  const path = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const nav = [
    { href: "/app", label: "Assistants", icon: Bot, active: path === "/app" || path.startsWith("/app/a/") },
    ...(props.isClient
      ? []
      : [
          { href: "/app/clients", label: "Clients", icon: Users, active: path.startsWith("/app/clients") },
          { href: "/app/analytics", label: "Analytics", icon: BarChart3, active: path.startsWith("/app/analytics") },
        ]),
    { href: "/app/prompts", label: "Saved prompts", icon: Sparkles, active: path.startsWith("/app/prompts") },
    ...(props.isClient ? [] : [{ href: "/app/billing", label: "Plan & billing", icon: CreditCard, active: path.startsWith("/app/billing") }]),
    { href: "/app/account", label: props.isClient ? "Your account" : "Account & business", icon: CircleUser, active: path.startsWith("/app/account") },
    ...(props.isClient ? [] : [{ href: "/app/support", label: "Help & support", icon: LifeBuoy, active: path.startsWith("/app/support"), badge: props.supportUnread || 0 }]),
    ...(props.isAdmin ? [{ href: "/admin", label: "Admin", icon: ShieldCheck, active: path.startsWith("/admin") }] : []),
  ];

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/");
    router.refresh();
  }

  const content = (
    <div className="flex h-full flex-col">
      <div className="h-16 flex items-center px-5 border-b border-slate-200">
        <Link href="/app" onClick={() => setOpen(false)}>
          <Logo />
        </Link>
      </div>
      <nav className="flex-1 p-3 space-y-1" aria-label="Main">
        {nav.map((n) => (
          <Link
            key={n.href}
            href={n.href}
            onClick={() => setOpen(false)}
            className={cx(
              "flex items-center gap-2.5 rounded-lg px-3 py-2.5 lg:py-2 text-sm font-medium transition-colors duration-200",
              n.active ? "bg-brand-50 text-brand-700" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900",
            )}
          >
            <n.icon size={17} /> {n.label}
            {"badge" in n && !!n.badge && (
              <span className="ml-auto rounded-full bg-red-600 text-white px-1.5 text-[11px] leading-4" aria-label={`${n.badge} new ${n.badge === 1 ? "reply" : "replies"}`}>
                {n.badge}
              </span>
            )}
          </Link>
        ))}
      </nav>
      <div className="p-4 border-t border-slate-200 space-y-4">
        {!props.isClient && (
        <div className="rounded-lg bg-slate-50 border border-slate-200 p-3">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold text-slate-800">{props.planName} plan</span>
            {!props.paid && (
              <Link href="/app/billing" className="text-xs text-brand-600 font-medium hover:underline">Upgrade</Link>
            )}
          </div>
          <Meter label="Messages this month" value={props.usage.messages} max={props.usage.messageLimit} />
        </div>
        )}
        <ThemeToggle />
        <div className="flex items-center gap-2">
          <div className="h-8 w-8 rounded-full bg-gradient-to-br from-brand-500 to-purple-500 text-white flex items-center justify-center text-sm font-semibold shrink-0">
            {(props.name || props.email)[0]?.toUpperCase()}
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-sm font-medium truncate">{props.name || "Account"}</div>
            <div className="text-xs text-slate-500 truncate">{props.email}</div>
          </div>
          <button onClick={logout} className="h-11 w-11 lg:h-8 lg:w-8 flex items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900" title="Log out" aria-label="Log out">
            <LogOut size={16} />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <>
      <header className="lg:hidden sticky top-0 z-30 flex h-14 items-center justify-between border-b border-slate-200 bg-white px-4">
        <Logo />
        <button onClick={() => setOpen(true)} aria-label="Open menu" aria-expanded={open} className="h-11 w-11 -mr-2 flex items-center justify-center rounded-md">
          <Menu size={20} />
        </button>
      </header>
      <aside aria-label="Sidebar" className="hidden lg:block fixed inset-y-0 left-0 w-64 border-r border-slate-200 bg-white">{content}</aside>
      {open && (
        <div className="lg:hidden fixed inset-0 z-40">
          <div className="absolute inset-0 bg-slate-900/40" onClick={() => setOpen(false)} />
          <aside aria-label="Mobile menu" className="absolute inset-y-0 left-0 w-72 bg-white shadow-xl">
            <button onClick={() => setOpen(false)} className="absolute right-2 top-2.5 h-11 w-11 flex items-center justify-center rounded-md" aria-label="Close menu">
              <X size={18} />
            </button>
            {content}
          </aside>
        </div>
      )}
    </>
  );
}
