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

// "6 End of Build" over two short lines, so it fits beside the ring.
function wrapWords(text: string, max: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(" ")) {
    const next = line ? `${line} ${word}` : word;
    if (next.length > max && line) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines.slice(0, 3);
}

interface Callout {
  label: string;
  figure: string;
  lines: string[];
  side: 1 | -1;
  ax: number;
  ay: number;
  top: number;
  height: number;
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

  const W = 360;
  const R = 104;
  const H = R * 2 + 44;
  const cx = W / 2;
  const cy = H / 2;
  const LINE = 10.5;

  let angle = 0;
  const gap = slices.length > 1 ? 0.014 : 0;
  const arcs = slices.map((s) => {
    const span = (cents(s) / total) * Math.PI * 2;
    const a0 = angle + gap / 2;
    const mid = angle + span / 2;
    const a1 = angle + span - gap / 2;
    angle += span;
    return { s, mid, d: ringPath(cx, cy, 68, R, a0, Math.max(a0 + 0.001, a1)) };
  });

  // A name and figure for every slice, on the side it faces, kept clear of each other.
  const callouts: Callout[] = arcs.map(({ s, mid }) => {
    const name = s.kind === "phase" ? s.label.replace(/^Phase (\d+): /, "$1 ") : s.label;
    const lines = wrapWords(name, 11);
    return {
      label: s.label,
      figure: `${compact(cents(s))} ${percent(cents(s), total)}`,
      lines,
      side: Math.sin(mid) >= 0 ? 1 : -1,
      ax: cx + (R + 1) * Math.sin(mid),
      ay: cy - (R + 1) * Math.cos(mid),
      top: 0,
      height: (lines.length + 1) * LINE,
    };
  });
  for (const side of [1, -1] as const) {
    const group = callouts.filter((c) => c.side === side).sort((a, b) => a.ay - b.ay);
    let floor = 4;
    for (const c of group) {
      c.top = Math.max(c.ay - c.height / 2, floor);
      floor = c.top + c.height + 6;
    }
    let ceiling = H - 4;
    for (let i = group.length - 1; i >= 0; i--) {
      group[i].top = Math.min(group[i].top, ceiling - group[i].height);
      ceiling = group[i].top - 6;
    }
  }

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
          <svg viewBox={`0 0 ${W} ${H}`} className="mx-auto mt-2 block w-full max-w-[520px]" role="img" aria-label={`Where the price goes, by ${view}`}>
            {arcs.map(({ s, d }) => (
              <path key={s.label} d={d} fill={color(s)} fillRule="evenodd">
                <title>{`${s.label}: ${formatCents(cents(s))} (${percent(cents(s), total)})`}</title>
              </path>
            ))}
            {callouts.map((c) => {
              const ey = c.top + c.height / 2;
              const tx = cx + c.side * (R + 18);
              return (
                <g key={c.label}>
                  <polyline
                    points={`${c.ax.toFixed(1)},${c.ay.toFixed(1)} ${(cx + c.side * (R + 10)).toFixed(1)},${ey.toFixed(1)} ${(cx + c.side * (R + 15)).toFixed(1)},${ey.toFixed(1)}`}
                    fill="none"
                    className="stroke-slate-400"
                    strokeWidth="0.8"
                  />
                  <text x={tx} y={c.top + 8} textAnchor={c.side === 1 ? "start" : "end"} fontSize="9" fontWeight="600" className="fill-slate-700">
                    {c.lines.map((line, i) => (
                      <tspan key={line} x={tx} dy={i === 0 ? 0 : LINE}>
                        {line}
                      </tspan>
                    ))}
                    <tspan x={tx} dy={LINE} fontWeight="500" className="fill-slate-500">
                      {c.figure}
                    </tspan>
                  </text>
                </g>
              );
            })}
            <text x={cx} y={cy - 6} textAnchor="middle" className="fill-slate-500" fontSize="10.5">
              {profit < 0 ? "Loss" : view === "estimate" ? "Planned profit" : charts.done ? "Profit" : "Profit if no more costs"}
            </text>
            <text x={cx} y={cy + 20} textAnchor="middle" fontSize="24" fontWeight="700" className={profit < 0 ? "fill-rose-700" : "fill-slate-900"}>
              {dollars(profit)}
            </text>
          </svg>
          {view === "estimate" && <div className="mt-1 text-xs text-slate-500">Profit includes the contingency until it's needed.</div>}
        </>
      )}
    </div>
  );
}

// ---- Estimate against actual ---------------------------------------------

// "$4.8K", "$39.7K", "$103K", "$1.2M": short enough to stand over a column.
function compact(cents: number): string {
  const a = Math.abs(cents) / 100;
  const sign = cents < 0 ? "-" : "";
  if (a >= 1_000_000) return `${sign}$${(a / 1_000_000).toFixed(1)}M`;
  if (a >= 100_000) return `${sign}$${Math.round(a / 1000)}K`;
  if (a >= 1000) return `${sign}$${(a / 1000).toFixed(1).replace(/\.0$/, "")}K`;
  return `${sign}$${Math.round(a)}`;
}

function Compare({ charts }: { charts: JobCharts }) {
  const rows = charts.compare;
  const W = 340;
  const H = 236;
  const left = 34;
  const right = W - 6;
  const top = 44; // room above the tallest column for its rotated value
  const bottom = H - 22;

  const max = Math.max(1, ...rows.flatMap((r) => [Math.abs(r.estimateCents), Math.abs(r.actualCents)]));
  const ticks = niceTicks(max);
  const yMax = ticks[ticks.length - 1] || max;
  const height = (cents: number) => (Math.abs(cents) / yMax) * (bottom - top);

  const slot = (right - left) / rows.length;
  const bar = Math.min(20, slot * 0.38);

  // Phases read as 1, 2, 3 under their columns, with the names listed below.
  const tag = (r: (typeof rows)[number]) => (r.kind === "profit" ? "Profit" : /^Phase (\d+):/.exec(r.label)?.[1] ?? "Other");
  const names = rows.flatMap((r) => {
    const m = /^Phase (\d+): (.*)$/.exec(r.label);
    return m ? [{ n: m[1], name: m[2] }] : [];
  });

  const actualColor = (r: (typeof rows)[number]) => {
    if (r.kind === "profit") return r.actualCents < 0 ? "var(--viz-bad)" : "var(--viz-profit)";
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
      <svg viewBox={`0 0 ${W} ${H}`} className="mt-2 block w-full" role="img" aria-label="Each phase's estimate beside what was spent, then profit">
        {ticks.map((t) => {
          const y = bottom - height(t);
          return (
            <g key={t}>
              <line x1={left} x2={right} y1={y} y2={y} className="stroke-slate-200" strokeWidth="1" />
              <text x={left - 5} y={y + 3} textAnchor="end" fontSize="9" className="fill-slate-500">
                {compact(t)}
              </text>
            </g>
          );
        })}
        {rows.map((r, i) => {
          const cx = left + slot * (i + 0.5);
          const columns = [
            { value: r.estimateCents, x: cx - bar - 1, color: "var(--viz-estimate)", note: "estimate", strong: false },
            { value: r.actualCents, x: cx + 1, color: actualColor(r), note: r.kind === "profit" && !charts.done ? "if no more costs" : "actual", strong: true },
          ];
          return (
            <g key={r.label}>
              {columns.map((c) => {
                const h = height(c.value);
                const labelX = c.x + bar / 2;
                return (
                  <g key={c.note}>
                    {h > 0 && (
                      <path d={`M${c.x} ${bottom} V${bottom - h + 3} Q${c.x} ${bottom - h} ${c.x + 3} ${bottom - h} H${c.x + bar - 3} Q${c.x + bar} ${bottom - h} ${c.x + bar} ${bottom - h + 3} V${bottom}Z`} fill={c.color}>
                        <title>{`${r.label}, ${c.note}: ${formatCents(c.value)}`}</title>
                      </path>
                    )}
                    {c.value !== 0 && (
                      <text
                        x={labelX}
                        y={bottom - h - 4}
                        transform={`rotate(-90 ${labelX} ${bottom - h - 4})`}
                        dominantBaseline="central"
                        fontSize="8.5"
                        fontWeight={c.strong ? 700 : 500}
                        className={c.strong ? "fill-slate-900" : "fill-slate-500"}
                      >
                        {compact(c.value)}
                      </text>
                    )}
                  </g>
                );
              })}
              <text x={cx} y={H - 7} textAnchor="middle" fontSize="10" className={r.kind === "profit" ? "fill-slate-900" : "fill-slate-700"} fontWeight={r.kind === "profit" ? 700 : 500}>
                {tag(r)}
              </text>
            </g>
          );
        })}
        <line x1={left} x2={right} y1={bottom} y2={bottom} className="stroke-slate-300" strokeWidth="1" />
      </svg>
      {names.length > 0 && (
        <div className="mt-1 flex flex-wrap gap-x-4 gap-y-0.5 text-xs text-slate-600">
          {names.map((p) => (
            <span key={p.n}>
              <span className="font-semibold text-slate-900">{p.n}</span> {p.name}
            </span>
          ))}
        </div>
      )}
      {!charts.done && <div className="mt-2 text-xs text-slate-500">Money not spent yet isn't counted as saved, so the profit column will shrink as costs come in.</div>}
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
        <text x={left + 3} y={y(h.priceCents) + 11} fontSize="9.5" className="fill-slate-500">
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
