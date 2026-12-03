import Link from "next/link";
import type { ReactNode } from "react";
import { Logo } from "./ui";

/** Where people write about privacy and complaints. Set up this mailbox (or forwarding) on helphai.in. */
export const CONTACT_EMAIL = "privacy@helphai.in";

/** Shared layout for the privacy policy and terms: readable width, plain headings, links between them. */
export function LegalPage({ title, updated, children }: { title: string; updated: string; children: ReactNode }) {
  return (
    <div className="min-h-screen bg-white">
      <header className="border-b border-slate-200">
        <div className="mx-auto flex max-w-3xl items-center justify-between px-5 py-3">
          <Link href="/" className="inline-flex min-h-11 items-center" aria-label="HelpHai home">
            <Logo />
          </Link>
          <nav className="flex gap-5 text-sm text-slate-600">
            <Link href="/privacy" className="py-2 hover:text-slate-900">Privacy</Link>
            <Link href="/terms" className="py-2 hover:text-slate-900">Terms</Link>
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-3xl px-5 py-10 text-[15px] leading-7 text-slate-700 [&_a]:text-brand-700 [&_a]:underline [&_a]:underline-offset-2 [&_h2]:mt-10 [&_h2]:mb-3 [&_h2]:text-xl [&_h2]:font-semibold [&_h2]:text-slate-900 [&_h3]:mt-6 [&_h3]:mb-2 [&_h3]:font-semibold [&_h3]:text-slate-900 [&_li]:mt-1.5 [&_p]:mt-3 [&_strong]:text-slate-900 [&_ul]:mt-3 [&_ul]:list-disc [&_ul]:pl-6">
        <h1 className="text-3xl font-semibold tracking-tight text-slate-900">{title}</h1>
        <p className="!mt-2 text-sm text-slate-500">Last updated: {updated}</p>
        {children}
      </main>
      <footer className="border-t border-slate-200 py-6 text-center text-sm text-slate-500">
        © {new Date().getFullYear()} HelpHai · <Link href="/privacy" className="hover:text-slate-900">Privacy</Link> ·{" "}
        <Link href="/terms" className="hover:text-slate-900">Terms</Link>
      </footer>
    </div>
  );
}
