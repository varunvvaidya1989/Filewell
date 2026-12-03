import { redirect } from "next/navigation";
import { AuthForm } from "@/components/AuthForm";
import { currentUser } from "@/lib/auth";
import { googleConfigured } from "@/lib/google";

export const metadata = { title: "Sign up" };

export default async function Page() {
  if (await currentUser()) redirect("/app");
  return <AuthForm mode="signup" google={googleConfigured()} />;
}
