// The full record of a job: price, money in and out, estimate against actual
// by phase and trade, and the estimating notes. Internal — not for the client.

import { useEffect, useState } from "react";
import { Navigate, useOutletContext } from "react-router-dom";
import { api, fetchBlob } from "../../api";
import { useView, withViewParams } from "../../context/ViewContext";
import { formatCents } from "../../lib/money";
import { formatDay } from "../../lib/consulting";
import type { ProjectDetailContext } from "../ProjectDetail";
import type { Job } from "../../types";

const card = "rounded-lg border border-slate-200 bg-white";
const signed = (cents: number) => (cents < 0 ? `-${formatCents(-cents)}` : formatCents(cents));

export function ReportsTab() {
  const { project } = useOutletContext<ProjectDetailContext>();
  return project.isPhased ? <PhasedReport key={project.id} /> : <Navigate to="../comparison" replace />;
}

function Row({ name, value, strong }: { name: string; value: string; strong?: boolean }) {
  return (
    <div className={`flex justify-between gap-3 ${strong ? "font-semibold text-slate-900" : "text-slate-600"}`}>
      <span>{name}</span>
      <span>{value}</span>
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
  const done = project.status === "COMPLETED";
  const left = t.estimateCostCents - t.costCents;
  const notes = job.phases.flatMap((p) => p.trades.filter((x) => x.notes).map((x) => ({ key: `${p.id}${x.categoryId}`, title: `${p.name} · ${x.name}`, notes: x.notes! })));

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
        <Row name="Payments received" value={formatCents(t.receivedCents)} />
        <Row name="Client still owes" value={formatCents(t.owedCents)} />
        <Row name="Actual costs" value={formatCents(t.costCents)} />
        <Row name={left < 0 ? "Over estimate" : done ? "Under estimate" : "Estimate left to spend"} value={formatCents(Math.abs(left))} />
        <div className="my-1 border-t border-slate-200" />
        <Row name="Cash position" value={signed(t.cashCents)} strong />
        <Row name="Profit if no more costs" value={signed(t.projectedCents)} strong />
      </div>

      <h2 className="mt-2 text-lg font-semibold text-slate-900">By phase and trade</h2>
      {job.phases.map((phase) => {
        const used = phase.trades.filter((x) => x.estimateCents || x.costCents || x.paidCents);
        if (used.length === 0 && !phase.costCents) return null;
        return (
          <div key={phase.id} className={card}>
            <div className="flex justify-between gap-3 border-b border-slate-100 px-4 py-3">
              <span className="font-semibold text-slate-900">{phase.name}</span>
              <span className="text-sm font-semibold text-slate-900">{formatCents(phase.priceCents)}</span>
            </div>
            {used.map((x) => {
              const diff = x.costCents - x.estimateCents;
              return (
                <div key={x.categoryId} className="border-b border-slate-100 px-4 py-2 text-sm">
                  <div className="text-slate-800">{x.name}</div>
                  <div className="flex flex-wrap justify-between gap-x-3 text-xs text-slate-500">
                    <span>Estimate {formatCents(x.estimateCents)}</span>
                    <span>Actual {formatCents(x.costCents)}</span>
                    <span className={diff > 0 ? "text-rose-700" : "text-emerald-700"}>
                      {diff > 0 ? `Over ${formatCents(diff)}` : done ? `Under ${formatCents(-diff)}` : `${formatCents(-diff)} left`}
                    </span>
                  </div>
                </div>
              );
            })}
            <div className="flex flex-col gap-1 px-4 py-3 text-xs">
              <Row name="Paid by client" value={formatCents(phase.paidCents)} />
              <Row name="Actual costs" value={formatCents(phase.costCents)} />
              <Row name="Profit if no more costs" value={signed(phase.projectedCents)} strong />
            </div>
          </div>
        );
      })}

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
    </div>
  );
}
