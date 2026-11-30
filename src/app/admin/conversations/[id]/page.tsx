import Link from "next/link";
import { notFound } from "next/navigation";
import { db, type Message } from "@/lib/db";
import { Badge, Card, fmtDate } from "@/components/ui";
import { Transcript } from "@/components/Transcript";
import { avatarSrc } from "@/components/CharacterAvatar";

type Row = { id: string; title: string; source: string; visitor_id: string | null; created_at: number; assistant: string; brand_color: string; avatar_seed: string; logo_url: string; character_name: string; owner: string };

export default async function AdminConversation({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const c = db()
    .prepare(
      `SELECT c.id, c.title, c.source, c.visitor_id, c.created_at, a.name AS assistant, a.brand_color, a.avatar_seed, a.logo_url, a.character_name, u.email AS owner
       FROM conversations c JOIN assistants a ON a.id = c.assistant_id JOIN users u ON u.id = a.user_id WHERE c.id = ?`,
    )
    .get(id) as Row | undefined;
  if (!c) notFound();
  const messages = db().prepare("SELECT * FROM messages WHERE conversation_id = ? ORDER BY created_at, rowid").all(id) as Message[];
  return (
    <div className="max-w-3xl mx-auto">
      <Link href="/admin" className="text-sm text-slate-500 hover:text-slate-800">← Back to admin</Link>
      <Card className="p-5 mt-3 mb-6">
        <h1 className="text-lg font-semibold">{c.title}</h1>
        <div className="text-sm text-slate-500 mt-1 flex flex-wrap gap-x-4 gap-y-1">
          <span>Assistant: {c.assistant} ({c.character_name})</span>
          <span>Owner: {c.owner}</span>
          <span>Started {fmtDate(c.created_at)}</span>
          <Badge tone={c.source === "widget" ? "brand" : c.source === "whatsapp" ? "green" : "slate"}>{c.source}</Badge>
        </div>
      </Card>
      <Transcript messages={messages} color={c.brand_color} avatar={avatarSrc(c)} />
    </div>
  );
}
