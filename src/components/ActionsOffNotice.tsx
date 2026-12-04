import Link from "next/link";

/** Shown on pages that only work when the assistant's Actions are on, with a link to turn them on. */
export function ActionsOffNotice({ assistantId, what }: { assistantId: string; what: string }) {
  return (
    <p className="mb-4 rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 text-sm text-amber-900">
      {what} when Actions are on.{" "}
      <Link href={`/app/a/${assistantId}/actions`} className="font-medium underline underline-offset-2">
        Turn them on in Actions → Mode &amp; playbook
      </Link>
      .
    </p>
  );
}
