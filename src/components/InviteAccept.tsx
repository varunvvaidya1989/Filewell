"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/client";
import { Button, ButtonLink, Input, Label } from "./ui";

export function InviteAccept(props: { token: string; email: string; accountExists: boolean; signedInAs: string | null }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const invitePath = `/invite/${props.token}`;

  async function go(fn: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    try {
      await fn();
      router.push("/app");
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.refresh();
  }

  const errorBox = error && <p role="alert" className="mt-4 text-sm text-red-600 bg-red-50 border border-red-200 rounded-md px-3 py-2">{error}</p>;

  // Signed in with the invited email: one click.
  if (props.signedInAs && props.signedInAs.toLowerCase() === props.email.toLowerCase())
    return (
      <div className="mt-6">
        {errorBox}
        <Button className="w-full py-2.5 mt-2" disabled={busy} onClick={() => go(() => api(`/api/invites/${props.token}/accept`, { method: "POST" }))}>
          {busy ? "Accepting…" : "Accept invite"}
        </Button>
      </div>
    );

  // Signed in as someone else.
  if (props.signedInAs)
    return (
      <div className="mt-6 text-sm text-slate-600">
        <p>
          You&apos;re logged in as <span className="font-medium text-slate-900">{props.signedInAs}</span>. This invite is for{" "}
          <span className="font-medium text-slate-900">{props.email}</span>.
        </p>
        <Button variant="secondary" className="w-full mt-4" onClick={logout}>Log out and continue</Button>
      </div>
    );

  // Has an account: log in first, then come back here.
  if (props.accountExists)
    return (
      <div className="mt-6 text-sm text-slate-600">
        <p>There&apos;s already an account for {props.email}. Log in to accept.</p>
        <ButtonLink href={`/login?next=${encodeURIComponent(invitePath)}&email=${encodeURIComponent(props.email)}`} className="w-full mt-4">
          Log in to accept
        </ButtonLink>
      </div>
    );

  // New here: set a name and password.
  return (
    <form
      className="mt-6 space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        const data = Object.fromEntries(new FormData(e.currentTarget));
        go(() => api(`/api/invites/${props.token}/signup`, { method: "POST", json: data }));
      }}
    >
      <p className="text-sm text-slate-600">Create your login to get started.</p>
      <label className="block">
        <Label>Email</Label>
        <Input value={props.email} readOnly disabled autoComplete="email" />
      </label>
      <label className="block">
        <Label>Your name</Label>
        <Input name="name" required autoComplete="name" maxLength={100} />
      </label>
      <label className="block">
        <Label>Password</Label>
        <Input name="password" type="password" required minLength={8} autoComplete="new-password" placeholder="At least 8 characters" />
      </label>
      {errorBox}
      <Button type="submit" className="w-full py-2.5" disabled={busy}>
        {busy ? "Creating your login…" : "Create login and accept"}
      </Button>
    </form>
  );
}
