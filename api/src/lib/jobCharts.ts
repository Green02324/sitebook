// The figures behind the job report's charts: where the price goes, how each
// phase compares with its estimate, and money in and out over the life of the
// job. The screen and the printed report both draw from this, so they agree.

export interface JobChartsInput {
  done: boolean;
  totals: { priceCents: number; estimateCostCents: number; costCents: number };
  phases: { name: string; estimateCents: number; costCents: number }[];
  costs: { date: string; amountCents: number }[];
  payments: { date: string; amountCents: number }[];
  // For the end of the history line on a job that is still open.
  today: string;
}

// A slice of the donut. Phases keep the same colour in both donuts: `slot` is
// the phase's place (0-5), and everything past the sixth folds into "other".
export interface Slice {
  label: string;
  kind: "phase" | "other" | "profit";
  slot: number | null;
  estimateCents: number;
  actualCents: number;
}

export interface CompareRow {
  label: string;
  kind: "phase" | "profit";
  estimateCents: number;
  actualCents: number;
}

export interface HistoryPoint {
  date: string;
  cents: number;
}

export interface JobCharts {
  // Phase costs plus profit, for the estimate and for what has been spent.
  split: Slice[];
  // Estimate against actual, phase by phase, then profit.
  compare: CompareRow[];
  // Running totals, oldest first. Null until there is something to draw.
  history: { costs: HistoryPoint[]; received: HistoryPoint[]; start: string; end: string; priceCents: number } | null;
  done: boolean;
}

const SLOTS = 6;

// Cumulative total after each day that had any entries.
function running(entries: { date: string; amountCents: number }[]): HistoryPoint[] {
  const byDay = new Map<string, number>();
  for (const e of entries) byDay.set(e.date, (byDay.get(e.date) ?? 0) + e.amountCents);
  let total = 0;
  return [...byDay.keys()].sort().map((date) => ({ date, cents: (total += byDay.get(date)!) }));
}

export function jobCharts(input: JobChartsInput): JobCharts {
  const { totals, phases } = input;

  // Costs logged to no phase still count against the price.
  const phaseActual = phases.reduce((s, p) => s + p.costCents, 0);
  const unassigned = Math.max(0, totals.costCents - phaseActual);
  const names = phases.slice(SLOTS);

  const split: Slice[] = phases.slice(0, SLOTS).map((p, i) => ({ label: p.name, kind: "phase", slot: i, estimateCents: p.estimateCents, actualCents: p.costCents }));
  const otherEstimate = names.reduce((s, p) => s + p.estimateCents, 0);
  const otherActual = names.reduce((s, p) => s + p.costCents, 0) + unassigned;
  if (otherEstimate > 0 || otherActual > 0) {
    split.push({ label: names.length > 0 ? "Other phases" : "Not in a phase", kind: "other", slot: null, estimateCents: otherEstimate, actualCents: otherActual });
  }
  split.push({
    label: "Profit",
    kind: "profit",
    slot: null,
    // Contingency not yet used is profit, so the estimate counts it.
    estimateCents: Math.max(0, totals.priceCents - totals.estimateCostCents),
    actualCents: Math.max(0, totals.priceCents - totals.costCents),
  });

  const compare: CompareRow[] = phases
    .filter((p) => p.estimateCents > 0 || p.costCents > 0)
    .map((p) => ({ label: p.name, kind: "phase", estimateCents: p.estimateCents, actualCents: p.costCents }));
  if (unassigned > 0) compare.push({ label: "Not in a phase", kind: "phase", estimateCents: 0, actualCents: unassigned });
  // Profit may be negative here; the chart shows it as a loss.
  compare.push({ label: "Profit", kind: "profit", estimateCents: totals.priceCents - totals.estimateCostCents, actualCents: totals.priceCents - totals.costCents });

  const costs = running(input.costs);
  const received = running(input.payments);
  const days = [...costs, ...received].map((p) => p.date).sort();
  const history =
    days.length === 0
      ? null
      : {
          costs,
          received,
          start: days[0],
          end: input.done ? days[days.length - 1] : [days[days.length - 1], input.today].sort().at(-1)!,
          priceCents: totals.priceCents,
        };

  return { split, compare, history, done: input.done };
}

export const dayNumber = (iso: string) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / 86_400_000;

// 0, then round steps up to the first one at or above the top.
export function niceTicks(top: number): number[] {
  const rough = top / 4;
  const mag = 10 ** Math.floor(Math.log10(Math.max(rough, 1)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= rough) ?? mag * 10;
  const ticks: number[] = [];
  for (let v = 0; ; v += step) {
    ticks.push(v);
    if (v >= top) break;
  }
  return ticks;
}
