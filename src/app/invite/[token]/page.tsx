import Link from "next/link";
import { currentUser } from "@/lib/auth";
import { viewInvite } from "@/lib/clients";
import { Logo } from "@/components/ui";
import { InviteAccept } from "@/components/InviteAccept";

export const metadata = { title: "Accept invite", robots: { index: false } };
export const dynamic = "force-dynamic";

const PERM_LABELS: Record<string, string> = { knowledge: "update its knowledge", inbox: "read its conversations", reply: "reply to its WhatsApp customers" };

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const invite = viewInvite(token);
  const user = await currentUser();

  const problem =
    !invite
      ? "This invite link isn't valid. Check you copied the whole link."
      : invite.status === "expired"
        ? "This invite link has expired. Ask for a new one."
        : invite.status === "used"
          ? "This invite link has already been used."
          : invite.status === "revoked"
            ? "This invite was cancelled."
            : invite.assistants.length === 0
              ? "The assistant in this invite no longer exists."
              : null;

  return (
    <main className="min-h-screen flex items-center justify-center bg-gradient-to-b from-brand-50/60 to-white px-4 py-12">
      <div className="w-full max-w-md">
        <Link href="/" className="flex justify-center mb-8 min-h-11 items-center" aria-label="Home">
          <Logo className="text-lg" />
        </Link>
        <div className="rounded-2xl border border-slate-200 bg-white p-7 shadow-sm">
          {problem || !invite ? (
            <>
              <h1 className="text-xl font-semibold">Can&apos;t use this invite</h1>
              <p className="text-sm text-slate-600 mt-2">{problem}</p>
              {user && (
                <Link href="/app" className="mt-5 inline-block text-sm text-brand-700 font-medium underline underline-offset-2">Go to your assistants</Link>
              )}
            </>
          ) : (
            <>
              <h1 className="text-xl font-semibold">You&apos;re invited</h1>
              <p className="text-sm text-slate-600 mt-2">
                <span className="font-medium text-slate-900">{invite.ownerName}</span> has invited{" "}
                <span className="font-medium text-slate-900">{invite.email}</span> to{" "}
                {invite.permissions.map((p) => PERM_LABELS[p]).join(" and ")} for:
              </p>
              <ul className="mt-3 space-y-1">
                {invite.assistants.map((a) => (
                  <li key={a.id} className="text-sm rounded-lg bg-slate-50 border border-slate-200 px-3 py-2 font-medium">{a.name}</li>
                ))}
              </ul>
              <InviteAccept
                token={token}
                email={invite.email}
                accountExists={invite.accountExists}
                signedInAs={user?.email ?? null}
              />
            </>
          )}
        </div>
      </div>
    </main>
  );
}
