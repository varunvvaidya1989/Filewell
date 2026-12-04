import Link from "next/link";
import { db, currentMonth } from "@/lib/db";
import { planFor } from "@/lib/plans";
import { BUSINESS_TYPES, formatPhone, type BusinessType } from "@/lib/profile";
import { Badge, Card, PageHeader, fmtDate } from "@/components/ui";

export const metadata = { title: "Admin" };

type UserRow = { id: string; email: string; name: string; plan: string; role: string; account_type: string; created_at: number; assistants: number; msgs: number;
  phone: string | null; business_type: string | null; business_name: string | null; city: string | null; state: string | null; country: string | null };
type ConvRow = { id: string; title: string; source: string; updated_at: number; assistant: string; owner: string; message_count: number };

export default async function AdminPage({ searchParams }: { searchParams: Promise<{ q?: string; source?: string }> }) {
  const { q = "", source = "all" } = await searchParams;
  const conn = db();
  const month = currentMonth();
  const stat = (sql: string, ...a: unknown[]) => (conn.prepare(sql).get(...a) as { n: number }).n;
  const stats = [
    ["Users", stat("SELECT COUNT(*) n FROM users")],
    ["Paying customers", stat("SELECT COUNT(*) n FROM users WHERE plan IN ('growth', 'agency', 'pro')")],
    ["Assistants", stat("SELECT COUNT(*) n FROM assistants")],
    ["Conversations", stat("SELECT COUNT(*) n FROM conversations")],
    ["AI messages (month)", stat("SELECT COUNT(*) n FROM usage_events WHERE month = ?", month)],
  ] as const;
  const users = conn
    .prepare(
      `SELECT u.id, u.email, u.name, u.plan, u.role, u.account_type, u.created_at,
        p.phone, p.business_type, p.business_name, p.city, p.state, p.country,
        (SELECT COUNT(*) FROM assistants a WHERE a.user_id = u.id) AS assistants,
        (SELECT COUNT(*) FROM usage_events e WHERE e.user_id = u.id AND e.month = ?) AS msgs
       FROM users u LEFT JOIN user_profiles p ON p.user_id = u.id ORDER BY u.created_at DESC LIMIT 100`,
    )
    .all(month) as UserRow[];
  const like = `%${q}%`;
  const convs = conn
    .prepare(
      `SELECT c.id, c.title, c.source, c.updated_at, a.name AS assistant, u.email AS owner,
        (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id) AS message_count
       FROM conversations c JOIN assistants a ON a.id = c.assistant_id JOIN users u ON u.id = a.user_id
       WHERE (? = 'all' OR c.source = ?)
         AND (? = '' OR c.title LIKE ? OR a.name LIKE ? OR u.email LIKE ? OR EXISTS (SELECT 1 FROM messages m WHERE m.conversation_id = c.id AND m.content LIKE ?))
       ORDER BY c.updated_at DESC LIMIT 100`,
    )
    .all(source, source, q, like, like, like, like) as ConvRow[];

  return (
    <div className="space-y-8">
      <PageHeader title="Admin overview" description="Every account, assistant and conversation on this HelpHai instance." />
      <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
        {stats.map(([label, n]) => (
          <Card key={label} className="p-4">
            <div className="text-xs text-slate-500">{label}</div>
            <div className="text-2xl font-semibold mt-1 tabular-nums">{n.toLocaleString()}</div>
          </Card>
        ))}
      </div>

      <section>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-3">
          <h2 className="font-semibold">Conversations</h2>
          <form className="flex flex-wrap gap-2">
            <select name="source" aria-label="Source" defaultValue={source} className="rounded-lg border border-slate-300 bg-white text-base sm:text-sm px-2 min-h-11 sm:min-h-9">
              <option value="all">All sources</option>
              <option value="widget">Widget</option>
              <option value="whatsapp">WhatsApp</option>
              <option value="app">Playground</option>
            </select>
            <input name="q" aria-label="Search conversations" defaultValue={q} placeholder="Search messages, assistants, owners…" className="rounded-lg border border-slate-300 px-3 min-h-11 sm:min-h-9 text-base sm:text-sm w-full sm:w-64 order-first sm:order-none" />
            <button className="rounded-lg bg-slate-900 text-white text-sm px-4 min-h-11 sm:min-h-9">Search</button>
          </form>
        </div>
        <Card className="overflow-x-auto" tabIndex={0} aria-label="Scrollable table">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs text-slate-500 uppercase tracking-wide">
              <tr><th className="px-4 py-2.5">Conversation</th><th className="px-4">Assistant</th><th className="px-4">Owner</th><th className="px-4">Source</th><th className="px-4">Msgs</th><th className="px-4">Updated</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {convs.map((c) => (
                <tr key={c.id} className="hover:bg-slate-50">
                  <td className="px-4 py-2.5 max-w-xs truncate"><Link href={`/admin/conversations/${c.id}`} className="block py-2 font-medium text-brand-700 hover:underline">{c.title}</Link></td>
                  <td className="px-4">{c.assistant}</td>
                  <td className="px-4 text-slate-500">{c.owner}</td>
                  <td className="px-4"><Badge tone={c.source === "widget" ? "brand" : c.source === "whatsapp" ? "green" : "slate"}>{c.source}</Badge></td>
                  <td className="px-4 tabular-nums">{c.message_count}</td>
                  <td className="px-4 text-slate-500 whitespace-nowrap">{fmtDate(c.updated_at)}</td>
                </tr>
              ))}
              {!convs.length && <tr><td colSpan={6} className="px-4 py-6 text-center text-slate-500">No conversations found.</td></tr>}
            </tbody>
          </table>
        </Card>
      </section>

      <section>
        <h2 className="font-semibold mb-3">Users</h2>
        <Card className="overflow-x-auto" tabIndex={0} aria-label="Scrollable table">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs text-slate-500 uppercase tracking-wide">
              <tr><th className="px-4 py-2.5">User</th><th className="px-4">Business</th><th className="px-4">Plan</th><th className="px-4">Assistants</th><th className="px-4">Messages (month)</th><th className="px-4">Joined</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {users.map((u) => (
                <tr key={u.id}>
                  <td className="px-4 py-2.5">
                    <div className="font-medium">{u.name || "—"} {u.role === "admin" && <Badge tone="amber">admin</Badge>} {u.account_type === "client" && <Badge tone="brand">client</Badge>}</div>
                    <div className="text-xs text-slate-500">{u.email}{u.phone ? ` · ${formatPhone(u.phone)}` : ""}</div>
                  </td>
                  <td className="px-4 py-2.5">
                    <div>{u.business_name || (u.business_type ? "—" : <span className="text-slate-400">Not set</span>)}</div>
                    <div className="text-xs text-slate-500">
                      {[u.business_type && BUSINESS_TYPES[u.business_type as BusinessType]?.label, u.city, u.state || (u.country !== "India" ? u.country : "")].filter(Boolean).join(" · ")}
                    </div>
                  </td>
                  <td className="px-4"><Badge tone={planFor(u.plan).id === "free" ? "slate" : "brand"}>{planFor(u.plan).name}</Badge></td>
                  <td className="px-4 tabular-nums">{u.assistants}</td>
                  <td className="px-4 tabular-nums">{u.msgs} / {planFor(u.plan).messagesPerMonth}</td>
                  <td className="px-4 text-slate-500 whitespace-nowrap">{fmtDate(u.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </section>
    </div>
  );
}
