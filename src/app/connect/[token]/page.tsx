import Link from "next/link";
import { db } from "@/lib/db";
import { findConnectLink } from "@/lib/google-signin";
import { Logo } from "@/components/ui";

export const metadata = { title: "Connect your calendar", robots: { index: false } };
export const dynamic = "force-dynamic";

/** Public page a client opens from a connect link: connects their Google Calendar to one assistant. */
export default async function ConnectPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const link = findConnectLink(token);
  const a = link ? (db().prepare("SELECT name, brand_name FROM assistants WHERE id = ?").get(link.assistant_id) as { name: string; brand_name: string } | undefined) : undefined;

  return (
    <main className="min-h-screen flex items-center justify-center bg-gradient-to-b from-brand-50/60 to-white px-4 py-12">
      <div className="w-full max-w-md">
        <Link href="/" className="flex justify-center mb-8 min-h-11 items-center" aria-label="Home">
          <Logo className="text-lg" />
        </Link>
        <div className="rounded-2xl border border-slate-200 bg-white p-7 shadow-sm">
          {!link || !a ? (
            <>
              <h1 className="text-xl font-semibold">Can&apos;t use this link</h1>
              <p className="text-sm text-slate-600 mt-2">This link has expired or was already used. Ask for a new one.</p>
            </>
          ) : (
            <>
              <h1 className="text-xl font-semibold">Connect your Google Calendar</h1>
              <p className="text-sm text-slate-600 mt-2">
                This lets the assistant for <span className="font-medium text-slate-900">{a.brand_name || a.name}</span> check when you&apos;re free and add the
                appointments customers book to your calendar.
              </p>
              <ul className="mt-4 space-y-1.5 text-sm text-slate-600 list-disc pl-5">
                <li>It reads only when you&apos;re busy, and the start, end and title of past events to suggest your services and hours.</li>
                <li>It never reads event descriptions or guest lists.</li>
                <li>New appointments show the service and a booking reference, not the customer&apos;s phone number.</li>
                <li>You can disconnect at any time from your Google account.</li>
              </ul>
              {/* A plain link: the API redirects to Google's sign-in. */}
              <a
                href={`/api/connect/${encodeURIComponent(token)}`}
                className="mt-6 inline-flex w-full min-h-11 items-center justify-center rounded-lg bg-brand-600 px-4 text-sm font-semibold text-white hover:bg-brand-700 transition-colors duration-200"
              >
                Connect with Google
              </a>
              <p className="text-xs text-slate-500 mt-3">The link works once and expires 24 hours after it was created.</p>
            </>
          )}
        </div>
      </div>
    </main>
  );
}
