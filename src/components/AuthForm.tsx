"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api } from "@/lib/client";
import { Button, Input, Label, Logo } from "./ui";

export function AuthForm({
  mode,
  next = "/app",
  email,
  google = false,
  initialError = "",
}: {
  mode: "login" | "signup";
  next?: string;
  email?: string;
  /** Show "Continue with Google" (the server has Google OAuth set up). */
  google?: boolean;
  /** An error passed back in the URL, e.g. from a Google sign-in that didn't finish. */
  initialError?: string;
}) {
  const router = useRouter();
  const [error, setError] = useState(initialError);
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError("");
    setLoading(true);
    const data = Object.fromEntries(new FormData(e.currentTarget));
    try {
      await api(`/api/auth/${mode}`, { method: "POST", json: data });
      router.push(next);
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
      setLoading(false);
    }
  }

  return (
    <main className="min-h-screen flex items-center justify-center bg-gradient-to-b from-brand-50/60 to-white px-4 py-12">
      <div className="w-full max-w-sm">
        <Link href="/" className="flex justify-center mb-8 min-h-11 items-center" aria-label="HelpHai home">
          <Logo className="text-lg" />
        </Link>
        <div className="rounded-2xl border border-slate-200 bg-white p-7 shadow-sm">
          <h1 className="text-xl font-semibold">{mode === "login" ? "Welcome back" : "Create your account"}</h1>
          <p className="text-sm text-slate-500 mt-1">
            {mode === "login" ? "Log in to manage your assistants." : "Launch your first AI assistant in minutes."}
          </p>
          {google && (
            <>
              <a
                href={`/api/auth/google${next !== "/app" ? `?next=${encodeURIComponent(next)}` : ""}`}
                className="mt-6 flex min-h-11 w-full items-center justify-center gap-3 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-800 shadow-sm transition-colors hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
              >
                <GoogleG />
                Continue with Google
              </a>
              <div className="mt-6 flex items-center gap-3 text-xs text-slate-400" aria-hidden>
                <span className="h-px flex-1 bg-slate-200" />
                or {mode === "login" ? "log in" : "sign up"} with email
                <span className="h-px flex-1 bg-slate-200" />
              </div>
            </>
          )}
          <form onSubmit={onSubmit} className="mt-6 space-y-4">
            {mode === "signup" && (
              <label className="block">
                <Label>Name</Label>
                <Input name="name" autoComplete="name" placeholder="Jane Cooper" />
              </label>
            )}
            <label className="block">
              <Label>Email</Label>
              <Input name="email" type="email" required autoComplete="email" placeholder="you@agency.com" defaultValue={email} />
            </label>
            <label className="block">
              <Label>Password</Label>
              <Input
                name="password"
                type="password"
                required
                minLength={mode === "signup" ? 8 : undefined}
                autoComplete={mode === "login" ? "current-password" : "new-password"}
                placeholder={mode === "signup" ? "At least 8 characters" : "••••••••"}
              />
            </label>
            {error && <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-md px-3 py-2">{error}</p>}
            <Button type="submit" disabled={loading} className="w-full py-2.5">
              {loading ? "Please wait…" : mode === "login" ? "Log in" : "Create account"}
            </Button>
          </form>
        </div>
        {mode === "signup" && (
          <p className="text-center text-xs text-slate-500 mt-4">
            By continuing you agree to our{" "}
            <Link href="/terms" className="underline underline-offset-2">Terms</Link> and{" "}
            <Link href="/privacy" className="underline underline-offset-2">Privacy policy</Link>.
          </p>
        )}
        <p className="text-center text-sm text-slate-500 mt-6">
          {mode === "login" ? (
            <>No account? <Link href="/signup" className="text-brand-700 font-medium underline underline-offset-2 inline-block py-2">Sign up free</Link></>
          ) : (
            <>Already have an account? <Link href="/login" className="text-brand-700 font-medium underline underline-offset-2 inline-block py-2">Log in</Link></>
          )}
        </p>
      </div>
    </main>
  );
}

/** Google's "G" mark, as Google's sign-in branding guidelines ask for. */
function GoogleG() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden>
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}
