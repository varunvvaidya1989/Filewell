import { ButtonLink, Logo } from "@/components/ui";

export default function NotFound() {
  return (
    <div className="min-h-screen flex flex-col items-center justify-center gap-4 p-6 text-center">
      <Logo />
      <h1 className="text-2xl font-semibold">Page not found</h1>
      <p className="text-slate-500 text-sm">The page you&apos;re looking for doesn&apos;t exist or you don&apos;t have access.</p>
      <ButtonLink href="/app">Go to dashboard</ButtonLink>
    </div>
  );
}
