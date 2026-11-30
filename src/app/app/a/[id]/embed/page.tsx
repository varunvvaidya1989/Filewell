import { requireUser } from "@/lib/auth";
import { requireAssistantPage } from "@/lib/access";
import { appUrl } from "@/lib/config";
import { appNames, iconVersion } from "@/lib/app-install";
import { EmbedControls } from "@/components/EmbedControls";

export default async function EmbedPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser();
  const { assistant: a } = requireAssistantPage(user, id, "manage");
  const { brand } = appNames(a);
  return (
    <EmbedControls
      assistantId={a.id}
      publicKey={a.public_key}
      enabled={!!a.widget_enabled}
      appUrl={appUrl()}
      brandColor={a.brand_color}
      app={{ characterName: a.character_name, brand, iconVersion: iconVersion(a), language: a.widget_language }}
    />
  );
}
