import Link from "next/link";
import { viewReset } from "@/lib/password-reset";
import { Logo } from "@/components/ui";
import { ResetPasswordForm } from "@/components/ResetPasswordForm";

export const metadata = { title: "Reset password", robots: { index: false } };
export const dynamic = "force-dynamic";

export default async function ResetPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const reset = viewReset(token);
  const problem = !reset
    ? "This reset link isn't valid. Check you copied the whole link."
    : reset.status === "used"
      ? "This reset link has already been used. Ask for a new one."
      : reset.status === "expired"
        ? "This reset link has expired. Ask for a new one."
        : null;

  return (
    <main className="min-h-screen flex items-center justify-center bg-gradient-to-b from-brand-50/60 to-white px-4 py-12">
      <div className="w-full max-w-sm">
        <Link href="/" className="flex justify-center mb-8 min-h-11 items-center" aria-label="Home">
          <Logo className="text-lg" />
        </Link>
        <div className="rounded-2xl border border-slate-200 bg-white p-7 shadow-sm">
          {problem || !reset ? (
            <>
              <h1 className="text-xl font-semibold">Can&apos;t use this link</h1>
              <p className="text-sm text-slate-600 mt-2">{problem}</p>
              <Link href="/login" className="mt-5 inline-block text-sm text-brand-700 font-medium underline underline-offset-2">Go to log in</Link>
            </>
          ) : (
            <>
              <h1 className="text-xl font-semibold">Choose a new password</h1>
              <p className="text-sm text-slate-600 mt-1">
                For <span className="font-medium text-slate-900">{reset.email}</span>. You&apos;ll be logged out everywhere else.
              </p>
              <ResetPasswordForm token={token} />
            </>
          )}
        </div>
      </div>
    </main>
  );
}
