"use client";
import { useEffect, useRef, useState } from "react";
import { cx } from "./ui";

/* Validated categorical slots (light surface): 1 blue = Website, 2 orange = WhatsApp. */
const SERIES = [
  { key: "widget" as const, label: "Website", color: "#257de0" },
  { key: "whatsapp" as const, label: "WhatsApp", color: "#f47230" },
];
/* Sequential blue ramp, light → dark, for the heatmap. */
const RAMP = ["#cce3fd", "#9dc8f7", "#6aabf1", "#338ced", "#2370cd", "#1757ac", "#0e3d7e"];
const GRID = "#e8edf3";
const AXIS_TEXT = "#64748b";

const fmtDay = (d: string, opts: Intl.DateTimeFormatOptions = { day: "numeric", month: "short" }) =>
  new Date(`${d}T00:00:00`).toLocaleDateString("en-IN", opts);

function niceMax(v: number) {
  if (v <= 4) return 4;
  const mag = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * mag >= v) return m * mag;
  return 10 * mag;
}

export function DailyQuestionsChart({ data }: { data: { day: string; widget: number; whatsapp: number }[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  // Draw at the container's real pixel width so text stays 11px on every screen.
  const wrapRef = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(720);
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(280, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, [table]);
  const totals = SERIES.map((s) => data.reduce((a, d) => a + d[s.key], 0));
  const max = niceMax(Math.max(1, ...data.map((d) => d.widget + d.whatsapp)));
  const H = 240, L = 36, R = 8, T = 12, B = 28;
  const pw = W - L - R, ph = H - T - B;
  const step = pw / data.length;
  const bw = Math.max(3, Math.min(28, step * 0.62));
  const y = (v: number) => T + ph - (v / max) * ph;
  const ticks = [0, max / 4, max / 2, (3 * max) / 4, max];
  const labelEvery = Math.ceil(data.length / Math.max(2, Math.floor(pw / 70)));
  const h = hover !== null ? data[hover] : null;

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
        <div className="flex flex-wrap gap-4" aria-label="Legend">
          {SERIES.map((s, i) => (
            <span key={s.key} className="flex items-center gap-1.5 text-xs text-slate-600">
              <span className="h-2.5 w-2.5 rounded-sm" style={{ background: s.color }} />
              {s.label} <span className="font-semibold text-slate-900 tabular-nums">{totals[i].toLocaleString("en-IN")}</span>
            </span>
          ))}
        </div>
        <button onClick={() => setTable((t) => !t)} aria-pressed={table} className="min-h-11 sm:min-h-7 text-xs font-medium text-brand-700 hover:underline">
          {table ? "Show chart" : "Show as table"}
        </button>
      </div>

      {table ? (
        <div className="max-h-64 overflow-y-auto rounded-lg border border-slate-200">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-xs text-slate-500 sticky top-0">
              <tr>
                <th className="text-left px-3 py-2">Date</th>
                <th className="text-right px-3">Website</th>
                <th className="text-right px-3">WhatsApp</th>
                <th className="text-right px-3">Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 tabular-nums">
              {[...data].reverse().map((d) => (
                <tr key={d.day}>
                  <td className="px-3 py-1.5">{fmtDay(d.day, { weekday: "short", day: "numeric", month: "short" })}</td>
                  <td className="px-3 text-right">{d.widget}</td>
                  <td className="px-3 text-right">{d.whatsapp}</td>
                  <td className="px-3 text-right font-medium">{d.widget + d.whatsapp}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="relative" ref={wrapRef}>
          <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} className="block max-w-full h-auto" role="img" aria-label="Customer questions per day by channel" onMouseLeave={() => setHover(null)}>
            {ticks.map((t) => (
              <g key={t}>
                <line x1={L} x2={W - R} y1={y(t)} y2={y(t)} stroke={GRID} strokeWidth={1} />
                <text x={L - 8} y={y(t) + 4} textAnchor="end" fontSize={12} fill={AXIS_TEXT}>
                  {Number.isInteger(t) ? t : t.toFixed(1)}
                </text>
              </g>
            ))}
            {data.map((d, i) => {
              const cx0 = L + i * step + step / 2;
              const x = cx0 - bw / 2;
              const segs = SERIES.map((s) => ({ ...s, v: d[s.key] })).filter((s) => s.v > 0);
              let acc = 0;
              return (
                <g key={d.day}>
                  {hover === i && <rect x={L + i * step} y={T} width={step} height={ph} fill="#f1f5f9" />}
                  {segs.map((s, j) => {
                    const y1 = y(acc + s.v);
                    const y0 = y(acc);
                    acc += s.v;
                    const top = j === segs.length - 1;
                    const hgt = Math.max(1, y0 - y1 - (j > 0 ? 2 : 0)); // 2px surface gap between stacked segments
                    const r = top ? Math.min(4, bw / 2, hgt) : 0;
                    return (
                      <path
                        key={s.key}
                        d={`M${x} ${y1 + hgt}V${y1 + r}${r ? `Q${x} ${y1} ${x + r} ${y1}` : ""}H${x + bw - r}${r ? `Q${x + bw} ${y1} ${x + bw} ${y1 + r}` : ""}V${y1 + hgt}Z`}
                        fill={s.color}
                      />
                    );
                  })}
                  {i % labelEvery === 0 && (
                    <text x={cx0} y={H - 8} textAnchor="middle" fontSize={12} fill={AXIS_TEXT}>
                      {fmtDay(d.day)}
                    </text>
                  )}
                  {/* hit target: the whole column, bigger than the mark */}
                  <rect x={L + i * step} y={T} width={step} height={ph + B} fill="transparent" onMouseEnter={() => setHover(i)} />
                </g>
              );
            })}
            <line x1={L} x2={W - R} y1={y(0)} y2={y(0)} stroke="#cbd5e1" strokeWidth={1} />
          </svg>
          {h && hover !== null && (
            <div
              className="pointer-events-none absolute top-2 z-10 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs shadow-lg"
              style={{ left: `${((L + hover * step + step / 2) / W) * 100}%`, transform: hover > data.length / 2 ? "translateX(calc(-100% - 12px))" : "translateX(12px)" }}
            >
              <div className="font-semibold text-slate-900 mb-1">{fmtDay(h.day, { weekday: "short", day: "numeric", month: "short" })}</div>
              {SERIES.map((s) => (
                <div key={s.key} className="flex items-center gap-2 text-slate-600">
                  <span className="h-2 w-2 rounded-sm" style={{ background: s.color }} />
                  {s.label}
                  <span className="ml-auto pl-4 font-medium text-slate-900 tabular-nums">{h[s.key]}</span>
                </div>
              ))}
              <div className="mt-1 pt-1 border-t border-slate-100 flex text-slate-600">
                Total <span className="ml-auto font-semibold text-slate-900 tabular-nums">{h.widget + h.whatsapp}</span>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

const DOW = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const hourLabel = (h: number) => (h === 0 ? "12am" : h < 12 ? `${h}am` : h === 12 ? "12pm" : `${h - 12}pm`);

export function HourHeatmap({ data, businessStart, businessEnd }: { data: number[][]; businessStart: number; businessEnd: number }) {
  const [hover, setHover] = useState<{ d: number; h: number } | null>(null);
  const max = Math.max(0, ...data.flat());
  const color = (v: number) => (v === 0 ? "#f1f5f9" : RAMP[Math.min(RAMP.length - 1, Math.floor((v / max) * (RAMP.length - 1e-9)))]);
  const total = data.flat().reduce((a, b) => a + b, 0);
  return (
    <div>
      <div className="overflow-x-auto" tabIndex={0} aria-label="Busiest hours heatmap (scrolls sideways)">
        <div className="min-w-[520px]" role="img" aria-label="Customer questions by weekday and hour">
          <div className="grid gap-[2px]" style={{ gridTemplateColumns: "36px repeat(24, minmax(0, 1fr))" }} onMouseLeave={() => setHover(null)}>
            <div />
            {Array.from({ length: 24 }, (_, h) => (
              <div key={h} className="text-xs text-slate-500 text-center">{h % 3 === 0 ? hourLabel(h) : ""}</div>
            ))}
            {data.map((row, d) => (
              <div key={d} className="contents">
                <div className="text-xs text-slate-500 flex items-center">{DOW[d]}</div>
                {row.map((v, h) => (
                  <div
                    key={h}
                    onMouseEnter={() => setHover({ d, h })}
                    className={cx("aspect-square rounded-[3px]", hover?.d === d && hover?.h === h && "ring-2 ring-slate-900")}
                    style={{ background: color(v) }}
                    title={`${DOW[d]} ${hourLabel(h)}: ${v} questions`}
                  />
                ))}
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500">
        <span className="h-4">
          {hover ? (
            <>
              <b className="text-slate-900">{DOW[hover.d]} {hourLabel(hover.h)}–{hourLabel((hover.h + 1) % 24)}</b> · {data[hover.d][hover.h]} question{data[hover.d][hover.h] === 1 ? "" : "s"}
              {(hover.d === 6 || hover.h < businessStart || hover.h >= businessEnd) && " · after hours"}
            </>
          ) : (
            `${total.toLocaleString("en-IN")} questions · hover a cell for details`
          )}
        </span>
        <span className="flex items-center gap-1.5">
          Fewer
          {RAMP.map((c) => (
            <span key={c} className="h-3 w-3 rounded-[3px]" style={{ background: c }} />
          ))}
          More
        </span>
      </div>
    </div>
  );
}
