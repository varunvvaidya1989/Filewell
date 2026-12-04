import { redirect } from "next/navigation";
import { requireOwner } from "@/lib/auth";
import { getProfile } from "@/lib/profile-store";
import { Card } from "@/components/ui";
import { ProfileForm } from "@/components/ProfileForm";

export const metadata = { title: "Welcome" };
export const dynamic = "force-dynamic";

/** One-time first step for agency owners: who they are and what kind of business they run. */
export default async function WelcomePage() {
  const user = await requireOwner();
  const { onboarded_at, ...profile } = getProfile(user);
  if (onboarded_at) redirect("/app");
  const first = user.name.trim().split(/\s+/)[0];
  return (
    <div className="p-4 sm:p-8 max-w-2xl mx-auto">
      <div className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight">Welcome to HelpHai{first ? `, ${first}` : ""}!</h1>
        <p className="text-slate-500 mt-1">A few details about you and your business, so we can set things up the right way. It takes under a minute.</p>
      </div>
      <Card className="p-5 sm:p-6">
        <ProfileForm initial={profile} mode="welcome" />
      </Card>
    </div>
  );
}
