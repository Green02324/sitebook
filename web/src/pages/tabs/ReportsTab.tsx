// The full record of a job: price, money in and out, estimate against actual
// by phase and trade, and the estimating notes. Internal — not for the client.

import { useEffect, useState } from "react";
import { Navigate, useOutletContext } from "react-router-dom";
import { api, fetchBlob } from "../../api";
import { useView, withViewParams } from "../../context/ViewContext";
import { formatCents } from "../../lib/money";
import { formatDay } from "../../lib/consulting";
import { phaseLabel } from "../../lib/phase";
import { JobChartsView } from "../../components/JobCharts";
import { lineNumbers, ownLine } from "../../lib/lines";
import type { ProjectDetailContext } from "../ProjectDetail";
import type { Job } from "../../types";

const card = "rounded-lg border border-slate-200 bg-white";
const signed = (cents: number) => (cents < 0 ? `-${formatCents(-cents)}` : formatCents(cents));

export function ReportsTab() {
  const { project } = useOutletContext<ProjectDetailContext>();
  return project.isPhased ? <PhasedReport key={project.id} /> : <Navigate to="../comparison" replace />;
}

// A loss reads red wherever it shows up, and an empty $0.00 steps back, so a
// long list of figures can be scanned without hunting for the bad ones.
function Row({ name, value, strong, tone }: { name: string; value: string; strong?: boolean; tone?: "good" | "bad" }) {
  const valueColor = tone === "bad" || value.startsWith("-") ? "text-rose-700" : tone === "good" ? "text-emerald-700" : value === "$0.00" ? "text-slate-400" : "";
  return (
    <div className={`flex justify-between gap-3 ${strong ? "font-semibold text-slate-900" : "text-slate-600"}`}>
      <span>{name}</span>
      <span className={valueColor}>{value}</span>
    </div>
  );
}

function PhasedReport() {
  const { project } = useOutletContext<ProjectDetailContext>();
  const view = useView();
  const [job, setJob] = useState<Job | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [printing, setPrinting] = useState(false);

  useEffect(() => {
    api
      .get<Job>(withViewParams(`/projects/${project.id}/job`, view))
      .then(setJob)
      .catch((e) => setError((e as Error).message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.id, view.targetUserId, view.readOnly]);

  async function openPdf() {
    // Opened straight from the tap so it isn't blocked as a popup.
    const tab = window.open("", "_blank");
    setPrinting(true);
    try {
      const url = URL.createObjectURL(await fetchBlob(withViewParams(`/projects/${project.id}/job/report-pdf`, view)));
      if (tab) tab.location.href = url;
      else window.location.href = url;
    } catch (e) {
      tab?.close();
      setError((e as Error).message);
    } finally {
      setPrinting(false);
    }
  }

  if (!job) return <div className="text-sm text-slate-500">{error ?? "Loading…"}</div>;
  const t = job.totals;
  // Until the job is finished, money not yet spent isn't money saved.
  const { review } = job;
  const done = review.done;
  const left = t.estimateCostCents - t.costCents;
  const notes = job.phases.flatMap((p, n) =>
    p.trades.flatMap((x) => [
      ...(x.notes ? [{ key: `${p.id}${x.categoryId}`, title: `${phaseLabel(n, p.name)} · ${x.name}`, notes: x.notes }] : []),
      ...x.lines.filter((l) => l.notes).map((l) => ({ key: l.id, title: `${phaseLabel(n, p.name)} · ${x.name} · ${l.title}`, notes: l.notes! })),
    ]),
  );

  // Only trades someone has measured.
  const measured = job.phases.flatMap((p, n) => p.trades.filter((x) => x.sqft).map((x) => ({ key: `${p.id}${x.categoryId}`, phase: phaseLabel(n, p.name), ...x })));

  return (
    <div className="flex flex-col gap-3">
      <button onClick={openPdf} disabled={printing} className="rounded-md bg-indigo-600 px-4 py-3 text-sm font-semibold text-white disabled:opacity-50">
        {printing ? "Preparing…" : "Download job report (PDF)"}
      </button>
      <div className="text-xs text-slate-500">For your records. It shows costs, profit and your private notes, so don't send it to the client.</div>
      {error && <div className="rounded-md bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</div>}

      <div className={`${card} flex flex-col gap-1 p-4 text-sm`}>
        <Row name="Estimated cost" value={formatCents(t.estimateCostCents)} />
        <Row name="Profit" value={formatCents(t.profitCents)} />
        <Row name="Contingency" value={formatCents(t.contingencyCents)} />
        <Row name="Client price" value={formatCents(t.priceCents)} strong />
        <div className="my-1 border-t border-slate-200" />
        <Row name="Funds received" value={formatCents(t.receivedCents)} />
        <Row name="Client still owes" value={formatCents(t.owedCents)} />
        <Row name="Actual costs" value={formatCents(t.costCents)} />
        <Row name={left < 0 ? "Over estimate" : done ? "Under estimate" : "Estimate left to spend"} value={formatCents(Math.abs(left))} tone={left < 0 ? "bad" : done && left > 0 ? "good" : undefined} />
        <div className="my-1 border-t border-slate-200" />
        <Row name={t.cashCents < 0 ? "Short (billed beyond funds received)" : "Funds still available"} value={formatCents(Math.abs(t.cashCents))} strong tone={t.cashCents < 0 ? "bad" : undefined} />
        <Row name="Profit if no more costs" value={signed(t.projectedCents)} strong />
      </div>

      <h2 className="mt-2 text-lg font-semibold text-slate-900">Charts</h2>
      <JobChartsView charts={job.charts} />

      <h2 className="mt-2 text-lg font-semibold text-slate-900">Projected vs actual</h2>
      <div className={card}>
        <div className={`${compareColumns} py-2 text-xs font-medium text-slate-500`}>
          <span>Phase</span>
          <span className="text-right">Projected</span>
          <span className="text-right">Actual</span>
          <span className="text-right">Result</span>
        </div>
        {job.phases.map((phase, index) =>
          phase.estimateCents || phase.costCents ? (
            <CompareRow key={phase.id} name={phaseLabel(index, phase.name)} estimate={phase.estimateCents} actual={phase.costCents} done={done} />
          ) : null,
        )}
        <CompareRow name="Total" estimate={t.estimateCostCents} actual={t.costCents} done={done} strong />
        <div className="flex items-center justify-between gap-3 border-t border-slate-200 px-3 py-3">
          <div>
            <div className="text-sm font-semibold text-slate-900">
              {review.actualProfitCents < 0 ? "Total loss" : done ? "Total profit" : "Profit if no more costs"}
            </div>
            <div className="text-xs text-slate-500">Planned {formatCents(review.plannedProfitCents)}</div>
          </div>
          <span className={`text-xl font-bold ${review.actualProfitCents < 0 ? "text-rose-700" : "text-emerald-700"}`}>
            {signed(review.actualProfitCents)}
          </span>
        </div>
      </div>

      <h2 className="mt-2 text-lg font-semibold text-slate-900">By phase and category</h2>
      {job.phases.map((phase, index) => {
        const used = phase.trades.filter((x) => x.estimateCents || x.costCents || x.paidCents || x.priceCents);
        if (used.length === 0 && !phase.costCents) return null;
        return (
          <div key={phase.id} className={card}>
            <div className="flex justify-between gap-3 border-b border-slate-100 px-4 py-3">
              <span className="font-semibold text-slate-900">{phaseLabel(index, phase.name)}</span>
              <span className="text-sm font-semibold text-slate-900">{formatCents(phase.priceCents)}</span>
            </div>
            {used.map((x) => {
              const diff = x.costCents - x.estimateCents;
              const number = phase.trades.indexOf(x) + 1;
              const numbers = lineNumbers(x, number);
              return (
                <div key={x.categoryId} className="border-b border-slate-100 px-4 py-2 text-sm">
                  <div className="text-slate-800">
                    <span className="mr-2 font-semibold text-slate-500">{number}</span>
                    {x.name}
                  </div>
                  <div className="flex flex-wrap justify-between gap-x-3 text-xs text-slate-500">
                    <span>Estimate {formatCents(x.estimateCents)}</span>
                    <span>Actual {formatCents(x.costCents)}</span>
                    <span className={`font-semibold ${diff > 0 ? "text-rose-700" : done && diff < 0 ? "text-emerald-700" : "text-slate-500"}`}>
                      {diff > 0 ? `Over ${formatCents(diff)}` : done ? `Under ${formatCents(-diff)}` : `${formatCents(-diff)} left`}
                    </span>
                  </div>
                  {x.lines
                    .filter((l) => (l.totalCents || l.totalSpentCents) && l.id !== ownLine(x)?.id)
                    .map((l) => (
                      <div key={l.id} className={`mt-1 flex justify-between gap-3 text-xs text-slate-600 ${(ownLine(x) ? l.depth : l.depth + 1) >= 3 ? "pl-12" : (ownLine(x) ? l.depth : l.depth + 1) === 2 ? "pl-8" : "pl-4"}`}>
                        <span className="min-w-0">
                          {numbers.get(l.id)} {l.title}
                          {l.quoted && <span className="ml-1 text-emerald-700">✓ Quote In</span>}
                        </span>
                        <span className={`shrink-0 ${l.totalSpentCents > l.totalCents ? "font-semibold text-rose-700" : ""}`}>
                          {formatCents(l.totalSpentCents)} of {formatCents(l.totalCents)}
                        </span>
                      </div>
                    ))}
                </div>
              );
            })}
            <div className="flex flex-col gap-1 px-4 py-3 text-xs">
              <Row name="Funds received" value={formatCents(phase.paidCents)} />
              <Row name="Actual costs" value={formatCents(phase.costCents)} />
              <Row name="Profit if no more costs" value={signed(phase.projectedCents)} strong />
            </div>
          </div>
        );
      })}

      {measured.length > 0 && (
        <>
          <h2 className="mt-2 text-lg font-semibold text-slate-900">Cost per square foot</h2>
          <div className={`${card} divide-y divide-slate-100`}>
            {measured.map((x) => {
              const area = x.sqft!;
              const per = (cents: number) => formatCents(Math.round(cents / area));
              // Roofers and siding crews quote by the "square" (100 sq ft).
              const bySquare = /roof|siding/i.test(x.name);
              return (
                <div key={x.key} className="px-4 py-3">
                  <div className="flex justify-between gap-3 text-sm font-semibold text-slate-900">
                    <span>
                      {x.name} <span className="font-normal text-slate-500">({x.phase})</span>
                    </span>
                    <span>{area.toLocaleString()} sq ft</span>
                  </div>
                  <div className="mt-1 flex flex-col gap-1 text-sm">
                    <Row name="Labor per sq ft" value={per(x.laborCostCents)} />
                    <Row name="Material per sq ft" value={per(x.materialCostCents)} />
                    <Row name="All costs per sq ft" value={per(x.costCents)} strong />
                    {bySquare && (
                      <Row
                        name="Per square (100 sq ft): labor / material"
                        value={`${per(x.laborCostCents * 100)} / ${per(x.materialCostCents * 100)}`}
                      />
                    )}
                  </div>
                  <div className="mt-1 text-xs text-slate-500">
                    Estimated: labor {per(x.laborEstimateCents)}, material {per(x.materialEstimateCents)} per sq ft
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}

      <h2 className="mt-2 text-lg font-semibold text-slate-900">Money in and out</h2>
      <div className={`${card} divide-y divide-slate-100 text-sm`}>
        {[
          ...job.payments.map((p) => ({ key: p.id, date: p.date, name: p.note ?? "Client payment", detail: p.split.map((s) => s.name).join(", "), cents: p.amountCents })),
          ...job.costs.map((c) => ({ key: c.id, date: c.date, name: c.vendor ?? "Cost", detail: c.appliedTo, cents: -c.amountCents })),
        ]
          .sort((a, b) => a.date.localeCompare(b.date))
          .map((x) => (
            <div key={x.key} className="flex justify-between gap-3 px-4 py-2">
              <span className="min-w-0">
                <span className="block text-slate-800">
                  {formatDay(x.date)} · {x.name}
                </span>
                <span className="block text-xs text-slate-500">{x.detail}</span>
              </span>
              <span className={x.cents < 0 ? "text-rose-700" : "text-emerald-700"}>{signed(x.cents)}</span>
            </div>
          ))}
        {job.payments.length + job.costs.length === 0 && <div className="px-4 py-4 text-slate-500">Nothing recorded yet.</div>}
      </div>

      {notes.length > 0 && (
        <>
          <h2 className="mt-2 text-lg font-semibold text-slate-900">Estimating notes</h2>
          <div className={`${card} divide-y divide-slate-100`}>
            {notes.map((n) => (
              <div key={n.key} className="px-4 py-3">
                <div className="text-sm font-medium text-slate-800">{n.title}</div>
                <div className="whitespace-pre-line text-xs text-slate-600">{n.notes}</div>
              </div>
            ))}
          </div>
        </>
      )}

      <h2 className="mt-2 text-lg font-semibold text-slate-900">What this job tells you</h2>
      <div className={`${card} flex flex-col gap-3 p-4 text-sm`}>
        <p className={`font-semibold ${TONES[review.headline.tone]}`}>{review.headline.text}</p>
        {review.points.map((point) => (
          <p key={point.text} className="flex gap-2">
            <span aria-hidden="true" className={`font-bold ${TONES[point.tone]}`}>
              {point.tone === "good" ? "✓" : point.tone === "bad" ? "!" : "•"}
            </span>
            <span className="text-slate-700">{point.text}</span>
          </p>
        ))}
      </div>
    </div>
  );
}

const compareColumns = "grid grid-cols-[minmax(0,1fr)_4.5rem_4.5rem_5rem] items-center gap-1 px-3 sm:grid-cols-[minmax(0,1fr)_8rem_8rem_9rem]";
const TONES = { good: "text-emerald-700", bad: "text-rose-700", note: "text-slate-900" };

// Whole dollars, so three money columns fit across a phone.
const whole = (cents: number) => `$${Math.round(cents / 100).toLocaleString("en-US")}`;

function CompareRow({ name, estimate, actual, done, strong }: { name: string; estimate: number; actual: number; done: boolean; strong?: boolean }) {
  const diff = estimate - actual;
  // Green is money saved on a finished job; red is over at any time.
  const color = diff < 0 ? "text-rose-700" : done && diff > 0 ? "text-emerald-700" : "text-slate-900";
  return (
    <div className={`${compareColumns} border-t border-slate-100 py-2 text-xs sm:text-sm ${strong ? "font-semibold" : ""}`}>
      <span className="text-slate-900">{name}</span>
      <span className="text-right text-slate-900">{whole(estimate)}</span>
      <span className="text-right text-slate-900">{whole(actual)}</span>
      <span className={`text-right font-semibold ${color}`}>
        {whole(Math.abs(diff))}
        <span className="block text-xs font-normal">{diff < 0 ? "over" : done ? (diff === 0 ? "on budget" : "under") : "left"}</span>
      </span>
    </div>
  );
}
