import { redirect } from "next/navigation";
import { AuthForm } from "@/components/AuthForm";
import { currentUser } from "@/lib/auth";
import { safeNextPath } from "@/lib/config";
import { googleConfigured } from "@/lib/google";
import { loginErrorMessage } from "@/lib/google-login";

export const metadata = { title: "Log in" };

export default async function Page({ searchParams }: { searchParams: Promise<{ next?: string; email?: string; error?: string }> }) {
  const sp = await searchParams;
  const next = safeNextPath(sp.next);
  if (await currentUser()) redirect(next);
  return <AuthForm mode="login" next={next} email={sp.email} google={googleConfigured()} initialError={loginErrorMessage(sp.error)} />;
}
