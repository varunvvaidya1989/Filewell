"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/client";
import { Button, Input, Label } from "./ui";

export function ResetPasswordForm({ token }: { token: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    if (data.get("password") !== data.get("confirm")) {
      setError("The two passwords don't match.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await api(`/api/password-reset/${token}`, { method: "POST", json: { password: data.get("password") } });
      router.push("/app");
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="mt-6 space-y-4">
      <label className="block">
        <Label>New password</Label>
        <Input name="password" type="password" required minLength={8} autoComplete="new-password" placeholder="At least 8 characters" />
      </label>
      <label className="block">
        <Label>Repeat new password</Label>
        <Input name="confirm" type="password" required minLength={8} autoComplete="new-password" />
      </label>
      {error && <p role="alert" className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-md px-3 py-2">{error}</p>}
      <Button type="submit" className="w-full py-2.5" disabled={busy}>
        {busy ? "Saving…" : "Set password and log in"}
      </Button>
    </form>
  );
}
