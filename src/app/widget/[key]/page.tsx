import type { Metadata } from "next";
import { getAssistantByPublicKey } from "@/lib/assistants";
import { getUserById } from "@/lib/auth";
import { planFor } from "@/lib/plans";
import { WidgetChat } from "@/components/WidgetChat";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ key: string }> }): Promise<Metadata> {
  const a = getAssistantByPublicKey((await params).key);
  return { title: { absolute: a ? a.brand_name || a.name : "Chat" }, robots: { index: false } };
}

export default async function WidgetPage({ params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  const a = getAssistantByPublicKey(key);
  if (!a || !a.widget_enabled)
    return <div className="h-dvh flex items-center justify-center text-sm text-slate-500 p-6 text-center">This assistant isn&apos;t available right now.</div>;
  const owner = getUserById(a.user_id);
  const showBranding = !(a.hide_branding && planFor(owner?.plan).whiteLabel);
  return (
    <WidgetChat
      publicKey={a.public_key}
      name={a.brand_name || a.name}
      logoUrl={a.logo_url}
      color={a.brand_color}
      welcome={a.welcome_message}
      showBranding={showBranding}
    />
  );
}
