import Link from "next/link";
import { Logo } from "@/components/ui";

export const metadata = { title: "Calendar connection", robots: { index: false } };

export default async function ConnectDone({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  return (
    <main className="min-h-screen flex items-center justify-center bg-gradient-to-b from-brand-50/60 to-white px-4 py-12">
      <div className="w-full max-w-md">
        <Link href="/" className="flex justify-center mb-8 min-h-11 items-center" aria-label="Home">
          <Logo className="text-lg" />
        </Link>
        <div className="rounded-2xl border border-slate-200 bg-white p-7 shadow-sm" role={error ? "alert" : "status"}>
          {error ? (
            <>
              <h1 className="text-xl font-semibold">Calendar not connected</h1>
              {/* Shown as text only; never rendered as HTML. */}
              <p className="text-sm text-slate-600 mt-2">{error.slice(0, 200)}</p>
            </>
          ) : (
            <>
              <h1 className="text-xl font-semibold">Calendar connected</h1>
              <p className="text-sm text-slate-600 mt-2">Thanks! You can close this page. The business will finish setting up booking.</p>
            </>
          )}
        </div>
      </div>
    </main>
  );
}
