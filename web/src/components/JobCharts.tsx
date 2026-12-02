// The job report's charts: where the price goes (donut), each phase's estimate
// against what was spent (bars, with profit last), and money in and out over
// the life of the job (lines). Colours come from the --viz-* variables in
// index.css, so they follow light and dark mode.

import { useState } from "react";
import { formatCents } from "../lib/money";
import type { JobCharts } from "../types";

const card = "rounded-lg border border-slate-200 bg-white p-4";

const dollars = (cents: number) => `${cents < 0 ? "-" : ""}$${Math.round(Math.abs(cents) / 100).toLocaleString("en-US")}`;
const percent = (part: number, whole: number) => (whole > 0 ? `${Math.round((part / whole) * 100)}%` : "");

const PHASE_COLORS = ["var(--viz-1)", "var(--viz-2)", "var(--viz-3)", "var(--viz-4)", "var(--viz-5)", "var(--viz-6)"];

function Swatch({ color }: { color: string }) {
  return <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: color }} />;
}

// ---- Donut ---------------------------------------------------------------

// A ring segment from angle a0 to a1 (radians, clockwise from the top).
function ringPath(cx: number, cy: number, inner: number, outer: number, a0: number, a1: number): string {
  const at = (r: number, a: number) => `${(cx + r * Math.sin(a)).toFixed(2)} ${(cy - r * Math.cos(a)).toFixed(2)}`;
  // One slice that is the whole ring: two half circles each way.
  if (a1 - a0 >= Math.PI * 2 - 0.001) {
    const ring = (r: number) => `M${cx} ${cy - r} A${r} ${r} 0 1 1 ${cx} ${cy + r} A${r} ${r} 0 1 1 ${cx} ${cy - r}Z`;
    return `${ring(outer)} ${ring(inner)}`;
  }
  const large = a1 - a0 > Math.PI ? 1 : 0;
  return `M${at(outer, a0)} A${outer} ${outer} 0 ${large} 1 ${at(outer, a1)} L${at(inner, a1)} A${inner} ${inner} 0 ${large} 0 ${at(inner, a0)}Z`;
}

function Donut({ charts }: { charts: JobCharts }) {
  const hasCosts = charts.split.some((s) => s.kind !== "profit" && s.actualCents > 0);
  const [view, setView] = useState<"estimate" | "actual">(hasCosts ? "actual" : "estimate");
  const cents = (s: JobCharts["split"][number]) => (view === "estimate" ? s.estimateCents : s.actualCents);
  const slices = charts.split.filter((s) => cents(s) > 0);
  const total = slices.reduce((sum, s) => sum + cents(s), 0);
  const profitRow = charts.compare[charts.compare.length - 1];
  const profit = view === "estimate" ? profitRow.estimateCents : profitRow.actualCents;
  const color = (s: JobCharts["split"][number]) => (s.kind === "profit" ? "var(--viz-profit)" : s.kind === "other" ? "var(--viz-other)" : PHASE_COLORS[s.slot ?? 0]);

  let angle = 0;
  const gap = slices.length > 1 ? 0.014 : 0;
  const arcs = slices.map((s) => {
    const span = (cents(s) / total) * Math.PI * 2;
    const a0 = angle + gap / 2;
    const a1 = angle + span - gap / 2;
    angle += span;
    return { s, d: ringPath(100, 100, 60, 92, a0, Math.max(a0 + 0.001, a1)) };
  });

  return (
    <div className={card}>
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-slate-900">Where the price goes</h3>
        <span className="flex rounded-md bg-slate-100 p-0.5" role="group" aria-label="Show">
          {(["estimate", "actual"] as const).map((v) => (
            <button
              key={v}
              onClick={() => setView(v)}
              aria-pressed={view === v}
              className={`rounded px-3 py-1 text-xs font-semibold capitalize ${view === v ? "bg-indigo-600 text-white" : "text-slate-600"}`}
            >
              {v}
            </button>
          ))}
        </span>
      </div>

      {total === 0 ? (
        <div className="py-6 text-sm text-slate-500">Nothing to show yet.</div>
      ) : (
        <>
          <svg viewBox="0 0 200 200" className="mx-auto mt-2 block w-full max-w-[220px]" role="img" aria-label={`Where the price goes, by ${view}`}>
            {arcs.map(({ s, d }) => (
              <path key={s.label} d={d} fill={color(s)} fillRule="evenodd">
                <title>{`${s.label}: ${formatCents(cents(s))} (${percent(cents(s), total)})`}</title>
              </path>
            ))}
            <text x="100" y="92" textAnchor="middle" className="fill-slate-500" fontSize="9.5">
              {profit < 0 ? "Loss" : view === "estimate" ? "Planned profit" : charts.done ? "Profit" : "Profit if no more costs"}
            </text>
            <text x="100" y="114" textAnchor="middle" fontSize="20" fontWeight="700" className={profit < 0 ? "fill-rose-700" : "fill-slate-900"}>
              {dollars(profit)}
            </text>
          </svg>

          <div className="mt-2 flex flex-col">
            {slices.map((s) => (
              <div key={s.label} className="flex items-center justify-between gap-3 border-t border-slate-100 py-1.5 text-sm">
                <span className="flex min-w-0 items-center gap-2 text-slate-700">
                  <Swatch color={color(s)} />
                  <span className="min-w-0 truncate">{s.label}</span>
                </span>
                <span className="shrink-0 text-slate-900">
                  {formatCents(cents(s))} <span className="text-xs text-slate-500">{percent(cents(s), total)}</span>
                </span>
              </div>
            ))}
          </div>
          {view === "estimate" && <div className="mt-1 text-xs text-slate-500">Profit includes the contingency until it's needed.</div>}
        </>
      )}
    </div>
  );
}

// ---- Estimate against actual ---------------------------------------------

function Compare({ charts }: { charts: JobCharts }) {
  const rows = charts.compare;
  const W = 340;
  const LABEL = 62; // room at the right for the value at the tip
  const max = Math.max(1, ...rows.flatMap((r) => [Math.abs(r.estimateCents), Math.abs(r.actualCents)]));
  const scale = (W - LABEL) / max;
  const ROW = 50;
  const truncate = (text: string) => (text.length > 40 ? `${text.slice(0, 39)}…` : text);

  const actualColor = (r: (typeof rows)[number]) => {
    if (r.kind === "profit") return r.actualCents < 0 ? "var(--viz-bad)" : "var(--viz-good)";
    return r.actualCents > r.estimateCents ? "var(--viz-bad)" : "var(--viz-1)";
  };

  return (
    <div className={card}>
      <h3 className="text-sm font-semibold text-slate-900">Estimate against actual</h3>
      <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
        <span className="flex items-center gap-1.5">
          <Swatch color="var(--viz-estimate)" /> Estimate
        </span>
        <span className="flex items-center gap-1.5">
          <Swatch color="var(--viz-1)" /> Actual
        </span>
        <span className="flex items-center gap-1.5">
          <Swatch color="var(--viz-bad)" /> Over the estimate
        </span>
      </div>
      <svg viewBox={`0 0 ${W} ${rows.length * ROW}`} className="mt-2 block w-full" role="img" aria-label="Each phase's estimate against what was spent, then profit">
        {rows.map((r, i) => {
          const y = i * ROW;
          const est = Math.abs(r.estimateCents) * scale;
          const act = Math.abs(r.actualCents) * scale;
          return (
            <g key={r.label}>
              <text x="0" y={y + 12} fontSize="11" className={r.kind === "profit" ? "fill-slate-900" : "fill-slate-700"} fontWeight={r.kind === "profit" ? 700 : 500}>
                {r.kind === "profit" ? (charts.done ? "Profit" : "Profit if no more costs") : truncate(r.label)}
              </text>
              {est > 0 && (
                <rect x="0" y={y + 18} width={Math.max(2, est)} height="10" rx="3" fill="var(--viz-estimate)">
                  <title>{`${r.label}, estimate: ${formatCents(r.estimateCents)}`}</title>
                </rect>
              )}
              <text x={(est > 0 ? Math.max(2, est) : 0) + 5} y={y + 27} fontSize="10" className="fill-slate-500">
                {dollars(r.estimateCents)}
              </text>
              {act > 0 && (
                <rect x="0" y={y + 31} width={Math.max(2, act)} height="10" rx="3" fill={actualColor(r)}>
                  <title>{`${r.label}, ${r.kind === "profit" ? "if no more costs" : "actual"}: ${formatCents(r.actualCents)}`}</title>
                </rect>
              )}
              <text x={(act > 0 ? Math.max(2, act) : 0) + 5} y={y + 40} fontSize="10" className="fill-slate-700" fontWeight="600">
                {dollars(r.actualCents)}
              </text>
            </g>
          );
        })}
      </svg>
      <div className="text-xs text-slate-500">
        {charts.done ? "" : "Money not spent yet isn't counted as saved, so the profit bar will shrink as costs come in."}
      </div>
    </div>
  );
}

// ---- Money in and out ------------------------------------------------------

const dayNumber = (iso: string) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / 86_400_000;
const dayLabel = (iso: string, withYear: boolean) =>
  new Date(`${iso}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", ...(withYear ? { year: "2-digit" } : {}) });

// 0, then round steps up to the top.
function niceTicks(top: number): number[] {
  const rough = top / 4;
  const mag = 10 ** Math.floor(Math.log10(Math.max(rough, 1)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= rough) ?? mag * 10;
  // Run up to the first step at or above the top, so nothing is drawn off the chart.
  const ticks: number[] = [];
  for (let v = 0; ; v += step) {
    ticks.push(v);
    if (v >= top) break;
  }
  return ticks;
}

function History({ charts }: { charts: JobCharts }) {
  const h = charts.history;
  if (!h) return null;
  const W = 340;
  const H = 190;
  const left = 44;
  const right = W - 10;
  const top = 12;
  const bottom = H - 24;

  const topValue = Math.max(h.priceCents, ...h.costs.map((p) => p.cents), ...h.received.map((p) => p.cents), 1);
  const ticks = niceTicks(topValue);
  const yMax = ticks[ticks.length - 1] || topValue;
  const x0 = dayNumber(h.start);
  const x1 = Math.max(dayNumber(h.end), x0 + 1);
  const x = (iso: string) => left + ((dayNumber(iso) - x0) / (x1 - x0)) * (right - left);
  const y = (cents: number) => bottom - (cents / yMax) * (bottom - top);

  // A running total holds its value until the next entry.
  const steps = (points: { date: string; cents: number }[]) => {
    let path = `M${left} ${y(0)}`;
    let last = 0;
    for (const p of points) {
      path += ` L${x(p.date).toFixed(1)} ${y(last).toFixed(1)} L${x(p.date).toFixed(1)} ${y(p.cents).toFixed(1)}`;
      last = p.cents;
    }
    return { path: `${path} L${right} ${y(last).toFixed(1)}`, last };
  };
  const spent = steps(h.costs);
  const received = steps(h.received);
  const withYear = x1 - x0 > 330;
  const xTicks = [h.start, h.end].filter((d, i, all) => all.indexOf(d) === i);
  const mid = new Date((x0 + x1) / 2 * 86_400_000).toISOString().slice(0, 10);
  if (x1 - x0 > 20) xTicks.splice(1, 0, mid);

  const series = [
    { name: "Money received", color: "var(--viz-1)", ...received },
    { name: "Costs", color: "var(--viz-2)", ...spent },
  ];

  return (
    <div className={card}>
      <h3 className="text-sm font-semibold text-slate-900">Money in and out</h3>
      <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
        {series.map((s) => (
          <span key={s.name} className="flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-4 shrink-0 rounded" style={{ background: s.color }} />
            {s.name} <span className="font-semibold text-slate-900">{formatCents(s.last)}</span>
          </span>
        ))}
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="mt-2 block w-full" role="img" aria-label="Money received and costs over time">
        {ticks.map((t) => (
          <g key={t}>
            <line x1={left} x2={right} y1={y(t)} y2={y(t)} className="stroke-slate-200" strokeWidth="1" />
            <text x={left - 6} y={y(t) + 3} textAnchor="end" fontSize="9.5" className="fill-slate-500">
              {t >= 10_000_00 ? `$${Math.round(t / 100_000)}K` : dollars(t)}
            </text>
          </g>
        ))}
        {/* What the job is worth: the line the money in climbs toward. */}
        <line x1={left} x2={right} y1={y(h.priceCents)} y2={y(h.priceCents)} className="stroke-slate-400" strokeWidth="1" strokeDasharray="0" />
        <text x={left + 3} y={y(h.priceCents) - 4} fontSize="9.5" className="fill-slate-500">
          Client price {dollars(h.priceCents)}
        </text>
        {xTicks.map((d, i) => (
          <text key={d} x={x(d)} y={H - 7} textAnchor={i === 0 ? "start" : i === xTicks.length - 1 ? "end" : "middle"} fontSize="9.5" className="fill-slate-500">
            {dayLabel(d, withYear)}
          </text>
        ))}
        {series.map((s) => (
          <g key={s.name}>
            <path d={s.path} fill="none" stroke={s.color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
            <circle cx={right} cy={y(s.last)} r="4" fill={s.color} className="stroke-white" strokeWidth="2">
              <title>{`${s.name}: ${formatCents(s.last)}`}</title>
            </circle>
          </g>
        ))}
      </svg>
    </div>
  );
}

export function JobChartsView({ charts }: { charts: JobCharts }) {
  return (
    <div className="flex flex-col gap-3">
      <Donut charts={charts} />
      <Compare charts={charts} />
      <History charts={charts} />
    </div>
  );
}
