import "server-only";
import { db } from "./db";

/**
 * Account analytics. Customer channels only (website widget + WhatsApp) — playground
 * test chats are excluded. All bucketing is in IST (UTC+05:30).
 */

export const PERIODS = { "7d": 7, "30d": 30, "90d": 90 } as const;
export type PeriodKey = keyof typeof PERIODS;

const IST = "'unixepoch', '+5 hours', '+30 minutes'";
const DAY_MS = 86_400_000;
const IST_OFFSET_MS = 5.5 * 3_600_000;
/** Business hours used for the after-hours metric: Mon–Sat, 09:00–18:00 IST. */
export const BUSINESS_HOURS = { start: 9, end: 18, days: "Mon–Sat" };

export type Kpis = {
  conversations: number;
  questions: number;
  people: number;
  replies: number;
  answeredFromKb: number; // replies that cited at least one knowledge source
  afterHours: number; // customer questions outside business hours
};

export type Analytics = {
  period: PeriodKey;
  days: string[]; // YYYY-MM-DD (IST), oldest first
  kpis: Kpis;
  previous: Kpis;
  daily: { day: string; widget: number; whatsapp: number }[];
  heatmap: number[][]; // [weekday 0=Mon..6=Sun][hour 0..23] customer questions
  assistants: {
    id: string;
    name: string;
    character_name: string;
    avatar_seed: string;
    brand_color: string;
    logo_url: string;
    conversations: number;
    questions: number;
    replies: number;
    kb: number;
    after_hours: number;
    last_at: number | null;
  }[];
  gaps: { conversation_id: string; assistant_id: string; assistant: string; question: string; at: number; source: string }[];
};

/** Start of today in IST, as a UTC epoch ms. */
function istMidnight(t = Date.now()) {
  return Math.floor((t + IST_OFFSET_MS) / DAY_MS) * DAY_MS - IST_OFFSET_MS;
}

export function analyticsFor(userId: string, period: PeriodKey, assistantId?: string | null): Analytics {
  const conn = db();
  const n = PERIODS[period];
  const end = istMidnight() + DAY_MS; // end of today (IST)
  const start = end - n * DAY_MS;
  const prevStart = start - n * DAY_MS;

  // Conversations in scope: this user's assistants, customer channels, optional single assistant.
  const scope = `c.source IN ('widget', 'whatsapp') AND a.user_id = @userId AND (@assistantId IS NULL OR a.id = @assistantId)`;
  const p = { userId, assistantId: assistantId || null };
  const afterHoursExpr = `(CAST(strftime('%w', m.created_at / 1000, ${IST}) AS INTEGER) = 0
      OR CAST(strftime('%H', m.created_at / 1000, ${IST}) AS INTEGER) < ${BUSINESS_HOURS.start}
      OR CAST(strftime('%H', m.created_at / 1000, ${IST}) AS INTEGER) >= ${BUSINESS_HOURS.end})`;

  const kpis = (from: number, to: number): Kpis => {
    const q = { ...p, from, to };
    const c = conn
      .prepare(`SELECT COUNT(*) n FROM conversations c JOIN assistants a ON a.id = c.assistant_id WHERE ${scope} AND c.created_at >= @from AND c.created_at < @to`)
      .get(q) as { n: number };
    const m = conn
      .prepare(
        `SELECT
           SUM(m.role = 'user') AS questions,
           COUNT(DISTINCT CASE WHEN m.role = 'user' THEN c.visitor_id END) AS people,
           SUM(m.role = 'assistant') AS replies,
           SUM(m.role = 'assistant' AND m.sources IS NOT NULL AND m.sources != '[]') AS kb,
           SUM(m.role = 'user' AND ${afterHoursExpr}) AS after_hours
         FROM messages m JOIN conversations c ON c.id = m.conversation_id JOIN assistants a ON a.id = c.assistant_id
         WHERE ${scope} AND m.created_at >= @from AND m.created_at < @to`,
      )
      .get(q) as Record<string, number | null>;
    return {
      conversations: c.n,
      questions: m.questions || 0,
      people: m.people || 0,
      replies: m.replies || 0,
      answeredFromKb: m.kb || 0,
      afterHours: m.after_hours || 0,
    };
  };

  const days = Array.from({ length: n }, (_, i) => new Date(start + i * DAY_MS + IST_OFFSET_MS).toISOString().slice(0, 10));
  const dailyRows = conn
    .prepare(
      `SELECT strftime('%Y-%m-%d', m.created_at / 1000, ${IST}) AS day, c.source, COUNT(*) AS n
       FROM messages m JOIN conversations c ON c.id = m.conversation_id JOIN assistants a ON a.id = c.assistant_id
       WHERE ${scope} AND m.role = 'user' AND m.created_at >= @from AND m.created_at < @to
       GROUP BY day, c.source`,
    )
    .all({ ...p, from: start, to: end }) as { day: string; source: "widget" | "whatsapp"; n: number }[];
  const byDay = new Map(days.map((d) => [d, { day: d, widget: 0, whatsapp: 0 }]));
  for (const r of dailyRows) {
    const row = byDay.get(r.day);
    if (row) row[r.source] += r.n;
  }

  const heatmap = Array.from({ length: 7 }, () => Array(24).fill(0) as number[]);
  const hm = conn
    .prepare(
      `SELECT CAST(strftime('%w', m.created_at / 1000, ${IST}) AS INTEGER) AS dow, CAST(strftime('%H', m.created_at / 1000, ${IST}) AS INTEGER) AS hour, COUNT(*) AS n
       FROM messages m JOIN conversations c ON c.id = m.conversation_id JOIN assistants a ON a.id = c.assistant_id
       WHERE ${scope} AND m.role = 'user' AND m.created_at >= @from AND m.created_at < @to
       GROUP BY dow, hour`,
    )
    .all({ ...p, from: start, to: end }) as { dow: number; hour: number; n: number }[];
  for (const r of hm) heatmap[(r.dow + 6) % 7][r.hour] = r.n; // SQLite: 0=Sunday → rows start Monday

  const assistants = conn
    .prepare(
      `SELECT a.id, a.name, a.character_name, a.avatar_seed, a.brand_color, a.logo_url,
         (SELECT COUNT(*) FROM conversations c WHERE c.assistant_id = a.id AND c.source IN ('widget','whatsapp') AND c.created_at >= @from AND c.created_at < @to) AS conversations,
         COALESCE(SUM(m.role = 'user'), 0) AS questions,
         COALESCE(SUM(m.role = 'assistant'), 0) AS replies,
         COALESCE(SUM(m.role = 'assistant' AND m.sources IS NOT NULL AND m.sources != '[]'), 0) AS kb,
         COALESCE(SUM(m.role = 'user' AND ${afterHoursExpr}), 0) AS after_hours,
         MAX(m.created_at) AS last_at
       FROM assistants a
       LEFT JOIN conversations c ON c.assistant_id = a.id AND c.source IN ('widget','whatsapp')
       LEFT JOIN messages m ON m.conversation_id = c.id AND m.created_at >= @from AND m.created_at < @to
       WHERE a.user_id = @userId AND (@assistantId IS NULL OR a.id = @assistantId)
       GROUP BY a.id ORDER BY questions DESC, a.created_at DESC`,
    )
    .all({ ...p, from: start, to: end }) as Analytics["assistants"];

  // Knowledge gaps: replies that found nothing in the knowledge base, with the question that triggered them.
  const gaps = conn
    .prepare(
      `SELECT c.id AS conversation_id, a.id AS assistant_id, a.name AS assistant, c.source, r.created_at AS at,
         (SELECT u.content FROM messages u WHERE u.conversation_id = r.conversation_id AND u.role = 'user' AND u.created_at <= r.created_at
          ORDER BY u.created_at DESC LIMIT 1) AS question
       FROM messages r JOIN conversations c ON c.id = r.conversation_id JOIN assistants a ON a.id = c.assistant_id
       WHERE ${scope} AND r.role = 'assistant' AND (r.sources IS NULL OR r.sources = '[]') AND r.created_at >= @from AND r.created_at < @to
       ORDER BY r.created_at DESC LIMIT 8`,
    )
    .all({ ...p, from: start, to: end }) as Analytics["gaps"];

  return {
    period,
    days,
    kpis: kpis(start, end),
    previous: kpis(prevStart, start),
    daily: days.map((d) => byDay.get(d)!),
    heatmap,
    assistants,
    gaps: gaps.filter((g) => g.question),
  };
}
