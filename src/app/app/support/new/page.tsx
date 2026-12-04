import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { requireOwner } from "@/lib/auth";
import { db } from "@/lib/db";
import { CATEGORIES, type Category } from "@/lib/support";
import { Card, PageHeader } from "@/components/ui";
import { NewRequestForm } from "@/components/Support";

export const metadata = { title: "New support request" };

export default async function NewSupportRequest({ searchParams }: { searchParams: Promise<{ type?: string }> }) {
  const user = await requireOwner();
  const { type } = await searchParams;
  const assistants = db().prepare("SELECT id, name FROM assistants WHERE user_id = ? ORDER BY name").all(user.id) as { id: string; name: string }[];
  return (
    <div className="p-4 sm:p-8 max-w-4xl mx-auto">
      <Link href="/app/support" className="inline-flex items-center gap-1 min-h-11 sm:min-h-6 text-xs text-slate-600 hover:text-slate-900 mb-2">
        <ChevronLeft size={14} /> Help & support
      </Link>
      <PageHeader title="New request" description="The more detail you give, the faster we can help." />
      <Card className="p-5 sm:p-6">
        <NewRequestForm assistants={assistants} initialCategory={type && type in CATEGORIES ? (type as Category) : undefined} />
      </Card>
    </div>
  );
}
