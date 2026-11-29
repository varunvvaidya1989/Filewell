import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { getOwnedAssistant } from "@/lib/assistants";
import { appUrl } from "@/lib/stripe";
import { EmbedControls } from "@/components/EmbedControls";

export default async function EmbedPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser();
  const a = getOwnedAssistant(user, id);
  if (!a) notFound();
  return <EmbedControls assistantId={a.id} publicKey={a.public_key} enabled={!!a.widget_enabled} appUrl={appUrl()} brandColor={a.brand_color} />;
}
