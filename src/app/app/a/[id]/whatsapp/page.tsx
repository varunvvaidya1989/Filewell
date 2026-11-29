import { notFound } from "next/navigation";
import { requireUser, getUserById } from "@/lib/auth";
import { getOwnedAssistant } from "@/lib/assistants";
import { db } from "@/lib/db";
import { appUrl } from "@/lib/config";
import { planFor } from "@/lib/plans";
import { channelForAssistant } from "@/lib/whatsapp";
import { WhatsAppSetup } from "@/components/WhatsAppSetup";

export default async function WhatsAppPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser();
  const a = getOwnedAssistant(user, id);
  if (!a) notFound();
  const ch = channelForAssistant(id);
  const conversations = (db().prepare("SELECT COUNT(*) n FROM conversations WHERE assistant_id = ? AND source = 'whatsapp'").get(id) as { n: number }).n;
  return (
    <WhatsAppSetup
      assistantId={id}
      characterName={a.character_name}
      allowed={planFor(getUserById(a.user_id)?.plan).whatsapp}
      status={{
        connected: !!ch,
        enabled: !!ch?.enabled,
        phoneNumberId: ch?.phone_number_id || "",
        displayNumber: ch?.display_number || "",
        webhookUrl: ch ? `${appUrl()}/api/whatsapp/${ch.hook_id}` : null,
        verifyToken: ch?.verify_token || null,
        verifiedAt: ch?.verified_at || null,
        lastInboundAt: ch?.last_inbound_at || null,
        lastError: ch?.last_error || null,
        conversations,
      }}
    />
  );
}
