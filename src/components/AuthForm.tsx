"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api } from "@/lib/client";
import { Button, Input, Label, Logo } from "./ui";

export function AuthForm({ mode, next = "/app", email }: { mode: "login" | "signup"; next?: string; email?: string }) {
  const router = useRouter();
  const [error, setError] = useState("");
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
        <Link href="/" className="flex justify-center mb-8 min-h-11 items-center" aria-label="Filewell home">
          <Logo className="text-lg" />
        </Link>
        <div className="rounded-2xl border border-slate-200 bg-white p-7 shadow-sm">
          <h1 className="text-xl font-semibold">{mode === "login" ? "Welcome back" : "Create your account"}</h1>
          <p className="text-sm text-slate-500 mt-1">
            {mode === "login" ? "Log in to manage your assistants." : "Launch your first AI assistant in minutes."}
          </p>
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
