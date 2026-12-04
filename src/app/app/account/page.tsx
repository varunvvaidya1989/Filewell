import { requireUser } from "@/lib/auth";
import { getProfile } from "@/lib/profile-store";
import { PageHeader } from "@/components/ui";
import { ProfileForm } from "@/components/ProfileForm";

export const metadata = { title: "Account" };
export const dynamic = "force-dynamic";

export default async function AccountPage() {
  const user = await requireUser();
  const { onboarded_at: _onboarded, ...profile } = getProfile(user);
  const isClient = user.account_type === "client";
  return (
    <div className="p-4 sm:p-8 max-w-5xl mx-auto space-y-6">
      <PageHeader
        title={isClient ? "Your account" : "Account & business"}
        description={isClient ? "Your name and contact details." : "Your contact details, your business, and the details printed on your invoices."}
      />
      <ProfileForm initial={profile} mode="account" isClient={isClient} />
    </div>
  );
}
