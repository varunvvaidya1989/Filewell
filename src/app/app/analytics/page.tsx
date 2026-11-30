import Link from "next/link";
import { ArrowDownRight, ArrowUpRight, BarChart3, BookOpen, Minus } from "lucide-react";
import { requireOwner } from "@/lib/auth";
import { analyticsFor, BUSINESS_HOURS, PERIODS, type Kpis, type PeriodKey } from "@/lib/analytics";
import { listAssistants } from "@/lib/assistants";
import { Card, EmptyState, PageHeader, fmtDate } from "@/components/ui";
import { CharacterAvatar } from "@/components/CharacterAvatar";
import { AnalyticsFilters } from "@/components/AnalyticsFilters";
import { DailyQuestionsChart, HourHeatmap } from "@/components/AnalyticsCharts";

export const metadata = { title: "Analytics" };

const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);

function Delta({ now, prev, suffix = "" }: { now: number; prev: number; suffix?: string }) {
  if (!prev && !now) return <span className="text-xs text-slate-500">No activity yet</span>;
  if (!prev) return <span className="text-xs text-slate-500">New this period</span>;
  const change = suffix ? now - prev : Math.round(((now - prev) / prev) * 100);
  const Icon = change > 0 ? ArrowUpRight : change < 0 ? ArrowDownRight : Minus;
  return (
    <span className="inline-flex items-center gap-0.5 text-xs text-slate-600">
      <Icon size={13} aria-hidden />
      {change > 0 ? "+" : ""}
      {change}
      {suffix || "%"} <span className="text-slate-500 ml-1">vs previous</span>
    </span>
  );
}

function Tile({ label, value, hint, delta }: { label: string; value: string; hint?: string; delta: React.ReactNode }) {
  return (
    <Card className="p-4">
      <div className="text-xs font-medium text-slate-500">{label}</div>
      <div className="mt-1 text-2xl font-semibold tracking-tight tabular-nums">{value}</div>
      <div className="mt-1">{delta}</div>
      {hint && <div className="mt-1 text-xs text-slate-500">{hint}</div>}
    </Card>
  );
}

const kbRate = (k: Kpis) => pct(k.answeredFromKb, k.replies);
const ahRate = (k: Kpis) => pct(k.afterHours, k.questions);

export default async function AnalyticsPage({ searchParams }: { searchParams: Promise<{ period?: string; a?: string }> }) {
  const user = await requireOwner();
  const sp = await searchParams;
  const period: PeriodKey = sp.period && sp.period in PERIODS ? (sp.period as PeriodKey) : "30d";
  const all = listAssistants(user.id);
  const assistantId = all.some((a) => a.id === sp.a) ? sp.a! : "";
  const data = analyticsFor(user.id, period, assistantId || null);
  const { kpis: k, previous: pv } = data;
  const fmt = (n: number) => n.toLocaleString("en-IN");
  const hasData = k.questions > 0;

  return (
    <div className="p-4 sm:p-8 max-w-6xl mx-auto space-y-6">
      <PageHeader
        title="Analytics"
        description="Customer conversations on your website widgets and WhatsApp. Playground tests are excluded. Times in IST."
        actions={<AnalyticsFilters period={period} assistantId={assistantId} assistants={all.map((a) => ({ id: a.id, name: a.name }))} />}
      />

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <Tile label="Conversations" value={fmt(k.conversations)} delta={<Delta now={k.conversations} prev={pv.conversations} />} />
        <Tile label="Customer questions" value={fmt(k.questions)} delta={<Delta now={k.questions} prev={pv.questions} />} />
        <Tile label="People helped" value={fmt(k.people)} hint="Unique visitors + WhatsApp numbers" delta={<Delta now={k.people} prev={pv.people} />} />
        <Tile
          label="Answered from knowledge"
          value={k.replies ? `${kbRate(k)}%` : "—"}
          hint="Replies that cited a source"
          delta={k.replies ? <Delta now={kbRate(k)} prev={pv.replies ? kbRate(pv) : 0} suffix=" pts" /> : <span className="text-xs text-slate-500">No replies yet</span>}
        />
        <Tile
          label="After-hours questions"
          value={k.questions ? `${ahRate(k)}%` : "—"}
          hint={`Outside ${BUSINESS_HOURS.days} ${BUSINESS_HOURS.start}am–${BUSINESS_HOURS.end - 12}pm`}
          delta={k.questions ? <span className="text-xs text-slate-600">{fmt(k.afterHours)} answered while closed</span> : <span className="text-xs text-slate-500">No questions yet</span>}
        />
      </div>

      {!hasData ? (
        <EmptyState icon={<BarChart3 size={32} />} title="No customer conversations in this period">
          Embed a widget or connect WhatsApp — charts fill in as soon as customers start asking questions.
        </EmptyState>
      ) : (
        <div className="grid gap-4">
          <Card className="p-5 min-w-0">
            <h2 className="font-semibold">Customer questions per day</h2>
            <p className="text-xs text-slate-500 mb-4">By channel · last {PERIODS[period]} days</p>
            <DailyQuestionsChart data={data.daily} />
          </Card>
          <Card className="p-5 min-w-0">
            <h2 className="font-semibold">Busiest hours</h2>
            <p className="text-xs text-slate-500 mb-4">Customer questions by weekday and hour (IST)</p>
            <div className="max-w-3xl">
              <HourHeatmap data={data.heatmap} businessStart={BUSINESS_HOURS.start} businessEnd={BUSINESS_HOURS.end} />
            </div>
          </Card>
        </div>
      )}

      <Card className="overflow-x-auto min-w-0" tabIndex={0} aria-label="Assistants table">
        <div className="px-5 pt-5 pb-3">
          <h2 className="font-semibold">By assistant</h2>
          <p className="text-xs text-slate-500">Last {PERIODS[period]} days</p>
        </div>
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs text-slate-500">
            <tr>
              <th className="px-5 py-2.5 font-medium">Assistant</th>
              <th className="px-3 font-medium text-right">Conversations</th>
              <th className="px-3 font-medium text-right">Questions</th>
              <th className="px-3 font-medium text-right">From knowledge</th>
              <th className="px-3 font-medium text-right">After hours</th>
              <th className="px-5 font-medium text-right">Last activity</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 tabular-nums">
            {data.assistants.map((a) => (
              <tr key={a.id} className="hover:bg-slate-50">
                <td className="px-5 py-3">
                  <Link href={`/app/analytics?period=${period}&a=${a.id}`} className="flex items-center gap-3 group">
                    <CharacterAvatar seed={a.avatar_seed} color={a.brand_color} url={a.logo_url} size={32} />
                    <span>
                      <span className="block font-medium group-hover:text-brand-700">{a.name}</span>
                      <span className="block text-xs text-slate-500">{a.character_name}</span>
                    </span>
                  </Link>
                </td>
                <td className="px-3 text-right">{fmt(a.conversations)}</td>
                <td className="px-3 text-right">{fmt(a.questions)}</td>
                <td className="px-3 text-right">{a.replies ? `${pct(a.kb, a.replies)}%` : "—"}</td>
                <td className="px-3 text-right">{a.questions ? `${pct(a.after_hours, a.questions)}%` : "—"}</td>
                <td className="px-5 text-right text-slate-500 whitespace-nowrap">{a.last_at ? fmtDate(a.last_at) : "—"}</td>
              </tr>
            ))}
            {!data.assistants.length && (
              <tr>
                <td colSpan={6} className="px-5 py-6 text-center text-slate-500">No assistants yet.</td>
              </tr>
            )}
          </tbody>
        </table>
      </Card>

      <Card className="p-5">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div>
            <h2 className="font-semibold">Knowledge gaps</h2>
            <p className="text-xs text-slate-500">Recent questions answered without any knowledge source — add content so the next answer is grounded.</p>
          </div>
        </div>
        {data.gaps.length === 0 ? (
          <p className="mt-4 text-sm text-slate-500">No gaps in this period: every reply cited the knowledge base.</p>
        ) : (
          <ul className="mt-4 divide-y divide-slate-100">
            {data.gaps.map((g) => (
              <li key={g.conversation_id + g.at} className="py-3 flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4">
                <div className="min-w-0 flex-1">
                  <p className="text-sm text-slate-900 truncate">“{g.question}”</p>
                  <p className="text-xs text-slate-500">
                    {g.assistant} · {g.source === "whatsapp" ? "WhatsApp" : "Website"} · {fmtDate(g.at)}
                  </p>
                </div>
                <div className="flex gap-3 text-xs font-medium shrink-0">
                  <Link href={`/app/a/${g.assistant_id}/conversations?c=${g.conversation_id}`} className="inline-flex items-center min-h-11 sm:min-h-6 text-slate-600 hover:text-slate-900">
                    View chat
                  </Link>
                  <Link href={`/app/a/${g.assistant_id}/knowledge`} className="inline-flex items-center gap-1 min-h-11 sm:min-h-6 text-brand-700 hover:underline">
                    <BookOpen size={12} /> Add knowledge
                  </Link>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
