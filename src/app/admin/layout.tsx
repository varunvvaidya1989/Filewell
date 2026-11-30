import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { Logo } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  await requireAdmin();
  return (
    <div className="min-h-screen bg-slate-50/50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto max-w-7xl px-4 sm:px-8 h-14 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Link href="/admin" className="inline-flex min-h-11 items-center" aria-label="Admin home"><Logo /></Link>
            <span className="rounded-md bg-slate-900 text-white text-xs px-2 py-0.5 font-medium">Admin</span>
          </div>
          <Link href="/app" className="inline-flex min-h-11 items-center text-sm text-slate-600 hover:text-slate-900">Back to app →</Link>
        </div>
      </header>
      <main className="mx-auto max-w-7xl px-4 sm:px-8 py-8">{children}</main>
    </div>
  );
}
