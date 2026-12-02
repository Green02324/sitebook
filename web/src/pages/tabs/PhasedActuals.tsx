// Money actually spent and received on a phased job. Costs and payments are
// separate tabs. Costs open phase, then category, then line, all on one page,
// and each row has an "i" that pops up its bills, notes and actions.

import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate, useOutletContext, useSearchParams } from "react-router-dom";
import { api } from "../../api";
import { useView, withViewParams } from "../../context/ViewContext";
import { Modal } from "../../components/Modal";
import { LineSheet, type LineValues } from "../../components/LineSheet";
import { centsToInputValue, formatCents, parseMoney } from "../../lib/money";
import { formatDay, todayLocal } from "../../lib/consulting";
import { phaseLabel } from "../../lib/phase";
import { lineNumbers, ownLine, underAny } from "../../lib/lines";
import type { ProjectDetailContext } from "../ProjectDetail";
import type { Job, JobBill, JobCost, JobPayment, JobPhase, JobTrade, LineKind } from "../../types";

const card = "rounded-lg border border-slate-200 bg-white";
const field = "mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-base sm:text-sm";
const label = "text-sm font-medium text-slate-700";

const signed = (cents: number) => (cents < 0 ? `-${formatCents(-cents)}` : formatCents(cents));
const tone = (cents: number) => (cents < 0 ? "text-rose-700" : "text-emerald-700");

type JobLine = JobTrade["lines"][number];

// The numbered lines worth showing, and the ones nobody has priced or billed.
function linesOf(trade: JobTrade) {
  const own = ownLine(trade);
  const listed = trade.lines.filter((l) => l.id !== own?.id);
  const live = trade.lines.filter((l) => l.depth === 0 && (l.totalCents > 0 || l.totalSpentCents > 0 || l.fixedPriceCents !== null)).map((l) => l.id);
  const used = listed.filter((l) => own || live.includes(l.id) || underAny(trade.lines, l, live));
  return { own, listed, used };
}

// Line, sub-line, sub-sub-line: the third level takes nothing under it.
const takesSubs = (trade: JobTrade, line: JobLine) => line.fixedPriceCents === null && line.depth + (ownLine(trade) ? 0 : 1) < 2;

// What a new entry starts with when opened from a phase or trade.
interface Preset {
  phaseId?: string;
  categoryId?: string;
  lineId?: string;
}

// The lines a saved payment was aimed at, including older ones aimed at a
// whole trade or one part of it.
function chosenLines(phase: JobPhase | undefined, from: { lineIds?: string[]; categoryId?: string | null; part?: string | null }): string[] {
  if (from.lineIds?.length) return from.lineIds;
  const trade = phase?.trades.find((t) => t.categoryId === from.categoryId);
  if (!trade) return [];
  return trade.lines.filter((l) => !from.part || l.kind === from.part || l.id === from.part).map((l) => l.id);
}

export function PhasedActuals() {
  const { project, readOnly, tradesVersion } = useOutletContext<ProjectDetailContext>();
  const view = useView();
  const base = `/projects/${project.id}/job`;
  const planBase = `/projects/${project.id}/plan`;
  const [job, setJob] = useState<Job | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cost, setCost] = useState<{ entry?: JobCost; preset?: Preset } | null>(null);
  const [payment, setPayment] = useState<{ entry?: JobPayment; preset?: Preset } | null>(null);
  const [addingUnder, setAddingUnder] = useState<{ phaseId: string; categoryId: string; parent?: JobLine } | null>(null);
  // The quick bill sheet, opened from the + Bill button on a line.
  const [quick, setQuick] = useState<{ phaseId: string; categoryId: string; line: JobLine; title: string; phaseName: string } | null>(null);
  // Which phases and categories are folded open.
  const [open, setOpen] = useState<Record<string, boolean>>({});
  // The open card lives in the address, so the phone's back gesture closes it
  // instead of leaving the page.
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const tab = params.get("tab") === "payments" ? "payments" : "costs";

  const load = () =>
    api
      .get<Job>(withViewParams(base, view))
      .then(setJob)
      .catch((e) => setError((e as Error).message));

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.id, view.targetUserId, view.readOnly, tradesVersion]);

  async function remove(path: string, question: string) {
    if (!confirm(question)) return;
    try {
      setJob(await api.delete<Job>(`${base}${path}`));
    } catch (e) {
      setError((e as Error).message);
    }
  }

  // A change to the estimate (a note or a new line), then the fresh figures.
  async function changePlan(request: () => Promise<unknown>) {
    setError(null);
    try {
      await request();
      await load();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  if (!job) return <div className="text-sm text-slate-500">{error ?? "Loading…"}</div>;

  const phaseIndex = job.phases.findIndex((p) => p.id === params.get("phase"));
  const phase = job.phases[phaseIndex];
  const trade = phase?.trades.find((t) => t.categoryId === params.get("cat"));
  const line = trade?.lines.find((l) => l.id === params.get("line"));

  const openCard = (phaseId: string, categoryId: string, lineId?: string) =>
    setParams({ phase: phaseId, cat: categoryId, ...(lineId ? { line: lineId } : {}) }, { state: { fromList: true } });
  // Same step as the back gesture when the card was opened from this page.
  const closeCard = () => (location.state?.fromList ? navigate(-1) : setParams({}, { replace: true }));
  // The card steps aside while one of these is up, and comes back after.
  const busy = Boolean(cost || payment || addingUnder || quick);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex rounded-lg bg-slate-200 p-1" role="tablist">
        {(["costs", "payments"] as const).map((name) => (
          <button
            key={name}
            role="tab"
            aria-selected={tab === name}
            onClick={() => setParams(name === "payments" ? { tab: name } : {}, { replace: true })}
            className={`flex-1 rounded-md py-2 text-sm font-semibold ${tab === name ? "bg-white text-slate-900" : "text-slate-600"}`}
          >
            {name === "costs" ? "Costs" : "Payments"}
          </button>
        ))}
      </div>

      {error && <div className="rounded-md bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</div>}

      {tab === "costs" ? (
        <CostsTab
          job={job}
          readOnly={readOnly}
          open={open}
          setOpen={setOpen}
          onInfo={openCard}
          onBill={setQuick}
          onCost={(preset) => setCost({ preset })}
          onEdit={(entry) => setCost({ entry })}
          onDelete={(id) => remove(`/costs/${id}`, "Delete this cost?")}
        />
      ) : (
        <PaymentsTab
          job={job}
          readOnly={readOnly}
          onPay={(preset) => setPayment({ preset })}
          onEdit={(entry) => setPayment({ entry })}
          onDelete={(id) => remove(`/payments/${id}`, "Delete this payment?")}
        />
      )}

      {phase && trade && !busy && (
        <ItemCard
          key={`${phase.id}:${trade.categoryId}:${line?.id ?? ""}`}
          phaseName={phaseLabel(phaseIndex, phase.name)}
          trade={trade}
          number={phase.trades.indexOf(trade) + 1}
          line={line}
          error={error}
          readOnly={readOnly}
          onClose={closeCard}
          onEditBill={(bill) => setCost({ entry: job.costs.find((c) => c.id === bill.id) })}
          onAddBill={async (body) => setJob(await api.post<Job>(`${base}/costs`, { phaseId: phase.id, categoryId: trade.categoryId, ...body }))}
          onPay={(lineId) => setPayment({ preset: { phaseId: phase.id, categoryId: trade.categoryId, lineId } })}
          onAddSub={(parent) => setAddingUnder({ phaseId: phase.id, categoryId: trade.categoryId, parent })}
          onNote={(notes) =>
            changePlan(() =>
              line
                ? api.put(`${planBase}/items/${line.id}`, { notes })
                : api.put(`${planBase}/phases/${phase.id}/trades/${trade.categoryId}`, { notes }),
            )
          }
        />
      )}

      {quick && (
        <QuickBill
          title={quick.title}
          phaseName={quick.phaseName}
          line={quick.line}
          onClose={() => setQuick(null)}
          onSave={async (body) => setJob(await api.post<Job>(`${base}/costs`, { phaseId: quick.phaseId, categoryId: quick.categoryId, ...body }))}
        />
      )}

      {cost && (
        <CostModal
          job={job}
          {...cost}
          onClose={() => setCost(null)}
          onSubmit={async (body) => setJob(cost.entry ? await api.put<Job>(`${base}/costs/${cost.entry.id}`, body) : await api.post<Job>(`${base}/costs`, body))}
        />
      )}
      {payment && (
        <PaymentModal
          job={job}
          {...payment}
          onClose={() => setPayment(null)}
          onSubmit={async (body) =>
            setJob(payment.entry ? await api.put<Job>(`${base}/payments/${payment.entry.id}`, body) : await api.post<Job>(`${base}/payments`, body))
          }
        />
      )}
      {addingUnder && (
        <LineSheet
          heading="Add sub-line"
          parentTitle={addingUnder.parent?.title}
          // The first sub-line starts with the main line's figure, so it isn't lost.
          startKind={addingUnder.parent?.kind as LineKind | undefined}
          startCents={addingUnder.parent && !addingUnder.parent.hasSubs ? addingUnder.parent.amountCents : 0}
          onClose={() => setAddingUnder(null)}
          onSave={(values: LineValues) => {
            const { phaseId, categoryId, parent } = addingUnder;
            setOpen((o) => ({ ...o, [phaseId]: true, [`${phaseId}:${categoryId}`]: true }));
            changePlan(() => api.post(`${planBase}/phases/${phaseId}/trades/${categoryId}/items`, { ...values, parentId: parent?.id }));
          }}
        />
      )}
    </div>
  );
}

// Whole dollars unless there are cents, to keep the columns quiet.
function short(cents: number): string {
  const value = (Math.abs(cents) / 100).toLocaleString("en-US", { minimumFractionDigits: cents % 100 ? 2 : 0, maximumFractionDigits: 2 });
  return `${cents < 0 ? "-" : ""}$${value}`;
}

// "$18,700 of $18,000", red once the bills pass the estimate.
function Billed({ spent, estimate }: { spent: number; estimate: number }) {
  return (
    <span className="shrink-0 text-right text-sm">
      <span className={`font-semibold ${spent > estimate ? "text-rose-700" : spent ? "text-slate-900" : "text-slate-500"}`}>{short(spent)}</span>
      <span className="text-slate-500"> of {short(estimate)}</span>
    </span>
  );
}

// The quick way to enter an invoice against a line.
function BillButton({ title, onClick }: { title: string; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      aria-label={`Add a bill for ${title}`}
      className="shrink-0 rounded-full border border-indigo-300 px-2 py-0.5 text-xs font-semibold text-indigo-700"
    >
      + Bill
    </button>
  );
}

function CostsTab({
  job,
  readOnly,
  open,
  setOpen,
  onInfo,
  onBill,
  onCost,
  onEdit,
  onDelete,
}: {
  job: Job;
  readOnly: boolean;
  open: Record<string, boolean>;
  setOpen: (change: (o: Record<string, boolean>) => Record<string, boolean>) => void;
  onInfo: (phaseId: string, categoryId: string, lineId?: string) => void;
  onBill: (bill: { phaseId: string; categoryId: string; line: JobLine; title: string; phaseName: string }) => void;
  onCost: (preset: Preset) => void;
  onEdit: (entry: JobCost) => void;
  onDelete: (id: string) => void;
}) {
  // Categories and lines with nothing estimated or billed stay out of the way.
  const [showEmpty, setShowEmpty] = useState<Record<string, boolean>>({});
  const [showAll, setShowAll] = useState(false);
  const t = job.totals;
  // Everything starts unfolded; tapping a heading folds it away.
  const toggle = (key: string) => setOpen((o) => ({ ...o, [key]: !(o[key] ?? true) }));

  return (
    <>
      <div className={`${card} flex items-center justify-between gap-3 px-4 py-3`}>
        <span className="text-sm text-slate-600">Billed so far</span>
        <Billed spent={t.costCents} estimate={t.estimateCostCents} />
      </div>
      {!readOnly && (
        <button onClick={() => onCost({})} className="rounded-md bg-indigo-600 px-4 py-3 text-sm font-semibold text-white">
          Add cost
        </button>
      )}

      <div className={`${card} divide-y divide-slate-200`}>
        {job.phases.map((phase, index) => {
          const isOpen = open[phase.id] ?? true;
          const used = phase.trades.filter((x) => x.estimateCents > 0 || x.costCents > 0 || x.priceCents > 0);
          const trades = showEmpty[phase.id] ? phase.trades : used;
          const empty = phase.trades.length - used.length;
          return (
            <div key={phase.id}>
              <button onClick={() => toggle(phase.id)} aria-expanded={isOpen} className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left">
                <span className="min-w-0 text-sm font-semibold text-slate-900">
                  {isOpen ? "▾" : "▸"} {phaseLabel(index, phase.name)}
                </span>
                <Billed spent={phase.costCents} estimate={phase.estimateCents} />
              </button>
              {isOpen && (
                <div className="border-t border-slate-100 bg-slate-50">
                  {trades.map((trade) => {
                    const number = phase.trades.indexOf(trade) + 1;
                    const numbers = lineNumbers(trade, number);
                    const { own, listed, used: live } = linesOf(trade);
                    // A category that is just its own priced line takes the bill itself.
                    const billOwn = !readOnly && listed.length === 0 && own && !own.hasSubs && own.totalCents > 0 ? own : null;
                    const key = `${phase.id}:${trade.categoryId}`;
                    const unfolded = listed.length > 0 && (open[key] ?? true);
                    const lines = showEmpty[key] ? listed : live;
                    const hidden = listed.length - live.length;
                    return (
                      <div key={trade.categoryId} className="border-b border-slate-100">
                        <div className="flex items-center pr-4">
                          {/* With nothing under it, the row opens the details itself. */}
                          <button
                            onClick={() => (listed.length ? toggle(key) : onInfo(phase.id, trade.categoryId))}
                            aria-expanded={listed.length ? unfolded : undefined}
                            aria-label={listed.length ? undefined : `Details for ${trade.name}`}
                            className="min-w-0 flex-1 py-3 pl-4 text-left"
                          >
                            <span className="text-sm text-slate-800">
                              <span className="inline-block w-4 text-slate-400">{listed.length ? (unfolded ? "▾" : "▸") : ""}</span>
                              <span className="mr-2 font-semibold text-slate-500">{number}</span>
                              {trade.name}
                            </span>
                          </button>
                          {billOwn && (
                            <BillButton
                              title={trade.name}
                              onClick={() => onBill({ phaseId: phase.id, categoryId: trade.categoryId, line: billOwn, title: `${number} ${trade.name}`, phaseName: phaseLabel(index, phase.name) })}
                            />
                          )}
                          <button
                            tabIndex={-1}
                            onClick={() => (listed.length ? toggle(key) : onInfo(phase.id, trade.categoryId))}
                            className="min-w-[8.5rem] shrink-0 py-3 pl-2 text-right"
                          >
                            <Billed spent={trade.costCents} estimate={trade.estimateCents} />
                          </button>
                        </div>
                        {unfolded && (
                          <div className="bg-white">
                            {lines.map((line) => {
                              const level = Math.max(1, (numbers.get(line.id)?.split(".").length ?? 2) - 1);
                              const billable = !readOnly && !line.hasSubs && line.totalCents > 0;
                              return (
                                <div key={line.id} className={`flex w-full items-center border-t border-slate-100 pr-4 ${level >= 3 ? "pl-16" : level === 2 ? "pl-12" : "pl-10"}`}>
                                  <button
                                    onClick={() => onInfo(phase.id, trade.categoryId, line.id)}
                                    aria-label={`Details for ${line.title}`}
                                    className="min-w-0 flex-1 py-2.5 text-left"
                                  >
                                    <span className="text-sm text-slate-700">
                                      <span className="mr-2 font-semibold text-slate-500">{numbers.get(line.id)}</span>
                                      {line.title}
                                      {line.quoted && <span className="ml-1 text-emerald-700" title="Quote In">✓</span>}
                                    </span>
                                  </button>
                                  {billable && (
                                    <BillButton
                                      title={line.title}
                                      onClick={() =>
                                        onBill({ phaseId: phase.id, categoryId: trade.categoryId, line, title: `${numbers.get(line.id)} ${line.title}`, phaseName: phaseLabel(index, phase.name) })
                                      }
                                    />
                                  )}
                                  <button tabIndex={-1} onClick={() => onInfo(phase.id, trade.categoryId, line.id)} className="min-w-[8.5rem] shrink-0 py-2.5 pl-2 text-right">
                                    <Billed spent={line.totalSpentCents} estimate={line.totalCents} />
                                  </button>
                                </div>
                              );
                            })}
                            {hidden > 0 && (
                              <button
                                onClick={() => setShowEmpty((x) => ({ ...x, [key]: !x[key] }))}
                                className="w-full border-t border-slate-100 py-2 pl-12 text-left text-xs font-medium text-slate-600"
                              >
                                {showEmpty[key] ? "Hide unpriced lines" : `Show ${hidden} unpriced line${hidden > 1 ? "s" : ""}`}
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                  {trades.length === 0 && <div className="py-3 pl-8 text-sm text-slate-500">Nothing estimated in this phase.</div>}
                  <div className="flex flex-wrap gap-x-5 py-2 pl-8 pr-4 text-xs font-medium">
                    {empty > 0 && (
                      <button onClick={() => setShowEmpty((x) => ({ ...x, [phase.id]: !x[phase.id] }))} className="py-1 text-slate-600">
                        {showEmpty[phase.id] ? "Hide unpriced" : `Show ${empty} unpriced`}
                      </button>
                    )}
                    {!readOnly && (
                      <button onClick={() => onCost({ phaseId: phase.id })} className="py-1 text-indigo-600">
                        + Other cost in this phase
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {t.unassignedCostCents > 0 && (
        <button onClick={() => setShowAll(true)} className="rounded-md bg-amber-50 px-3 py-2 text-left text-sm text-amber-800">
          {formatCents(t.unassignedCostCents)} of costs aren't assigned to a phase. Tap to see all bills.
        </button>
      )}

      <button onClick={() => setShowAll((v) => !v)} aria-expanded={showAll} className="self-start py-1 text-sm font-medium text-slate-600">
        {showAll ? "▾" : "▸"} All bills ({job.costs.length})
      </button>
      {showAll && (
        <div className={`${card} divide-y divide-slate-100`}>
          {job.costs.map((c) => (
            <div key={c.id} className="px-4 py-3">
              <div className="flex justify-between gap-3">
                <span className="text-sm font-medium text-slate-800">
                  {formatDay(c.date)}
                  {c.vendor && <span className="text-slate-500"> · {c.vendor}</span>}
                </span>
                <span className="text-sm font-semibold text-slate-900">{formatCents(c.amountCents)}</span>
              </div>
              <div className="text-xs text-slate-600">{c.appliedTo}</div>
              {(c.item || c.note) && <div className="whitespace-pre-line text-xs text-slate-500">{[c.item, c.note].filter(Boolean).join(" — ")}</div>}
              {!readOnly && (
                <div className="mt-1 flex gap-4 text-xs font-medium">
                  <button onClick={() => onEdit(c)} className="text-indigo-600">
                    Edit
                  </button>
                  <button onClick={() => onDelete(c.id)} className="text-rose-600">
                    Delete
                  </button>
                </div>
              )}
            </div>
          ))}
          {job.costs.length === 0 && <div className="px-4 py-4 text-sm text-slate-500">No costs yet.</div>}
        </div>
      )}
    </>
  );
}

function PaymentsTab({
  job,
  readOnly,
  onPay,
  onEdit,
  onDelete,
}: {
  job: Job;
  readOnly: boolean;
  onPay: (preset: Preset) => void;
  onEdit: (entry: JobPayment) => void;
  onDelete: (id: string) => void;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const t = job.totals;

  return (
    <>
      <div className={`${card} p-4`}>
        <div className="grid grid-cols-3 gap-2 text-center">
          <Figure name="Client price" value={formatCents(t.priceCents)} />
          <Figure name="Funds received" value={formatCents(t.receivedCents)} tone="text-emerald-700" />
          <Figure name="Still owed" value={formatCents(t.owedCents)} tone="text-amber-700" />
          <Figure name="Billed" value={formatCents(t.costCents)} />
          <Figure name={t.cashCents < 0 ? "Short" : "Still available"} value={formatCents(Math.abs(t.cashCents))} tone={tone(t.cashCents)} />
          <Figure name="Profit if no more costs" value={signed(t.projectedCents)} tone={tone(t.projectedCents)} />
        </div>
        {t.creditCents > 0 && <div className="mt-2 text-xs text-emerald-700">Client has paid {formatCents(t.creditCents)} more than the price.</div>}
      </div>
      {!readOnly && (
        <button onClick={() => onPay({})} className="rounded-md bg-emerald-600 px-4 py-3 text-sm font-semibold text-white">
          Record payment
        </button>
      )}

      <h2 className="mt-1 text-base font-semibold text-slate-900">Funds by phase</h2>
      <div className={`${card} divide-y divide-slate-100`}>
        {job.phases.map((phase, index) => (
          <div key={phase.id}>
            <button
              onClick={() => setOpen(open === phase.id ? null : phase.id)}
              aria-expanded={open === phase.id}
              className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left"
            >
              <span className="min-w-0 text-sm font-medium text-slate-900">{phaseLabel(index, phase.name)}</span>
              <span className={`shrink-0 text-right text-sm font-semibold ${tone(phase.cashCents)}`}>
                {short(Math.abs(phase.cashCents))}
                <span className="block text-xs font-normal text-slate-500">{phase.cashCents < 0 ? "short" : "available"}</span>
              </span>
            </button>
            {open === phase.id && (
              <div className="flex flex-col gap-1 bg-slate-50 px-4 py-3 text-sm text-slate-600">
                <Line name="Phase price" value={formatCents(phase.priceCents)} />
                <Line name="Funds received" value={formatCents(phase.paidCents)} />
                <Line name="Client still owes" value={formatCents(phase.owedCents)} />
                <Line name="Billed" value={formatCents(phase.costCents)} />
                <Line name="Profit if no more costs" value={signed(phase.projectedCents)} />
                {!readOnly && (
                  <button onClick={() => onPay({ phaseId: phase.id })} className="mt-2 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700">
                    Apply payment to this phase
                  </button>
                )}
              </div>
            )}
          </div>
        ))}
      </div>

      {job.schedule.length > 0 && (
        <>
          <h2 className="mt-1 text-base font-semibold text-slate-900">{job.changeOrders.length > 0 ? "Draws and change orders" : "Draws"}</h2>
          <div className={`${card} divide-y divide-slate-100`}>
            {job.schedule.map((s) => {
              const paid = s.dueCents > 0 && s.receivedCents >= s.dueCents;
              return (
                <div key={s.id} className="flex items-center justify-between gap-3 px-4 py-3">
                  <div>
                    <div className="text-sm font-medium text-slate-800">{s.label}</div>
                    <div className="text-xs text-slate-500">{s.dueWhen}</div>
                  </div>
                  <div className="text-right">
                    <div className="text-sm font-semibold text-slate-900">{formatCents(s.dueCents)}</div>
                    <div className={`text-xs ${paid ? "text-emerald-700" : "text-slate-500"}`}>
                      {paid ? "Paid" : s.receivedCents > 0 ? `${formatCents(s.receivedCents)} received` : "Not received"}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}

      <h2 className="mt-1 text-base font-semibold text-slate-900">Payments received</h2>
      <div className={`${card} divide-y divide-slate-100`}>
        {job.payments.map((p) => (
          <div key={p.id} className="px-4 py-3">
            <div className="flex justify-between gap-3">
              <span className="text-sm font-medium text-slate-800">
                {formatDay(p.date)}
                {p.note && <span className="text-slate-500"> · {p.note}</span>}
              </span>
              <span className="text-sm font-semibold text-emerald-700">{formatCents(p.amountCents)}</span>
            </div>
            {p.aimedAt && <div className="text-xs text-slate-600">Aimed at {p.aimedAt}</div>}
            {p.split.length > 0 && <div className="text-xs text-slate-500">Applied: {p.split.map((s) => `${s.name} ${formatCents(s.cents)}`).join(" · ")}</div>}
            {!readOnly && (
              <div className="mt-1 flex gap-4 text-xs font-medium">
                <button onClick={() => onEdit(p)} className="text-indigo-600">
                  Edit
                </button>
                <button onClick={() => onDelete(p.id)} className="text-rose-600">
                  Delete
                </button>
              </div>
            )}
          </div>
        ))}
        {job.payments.length === 0 && <div className="px-4 py-4 text-sm text-slate-500">No payments yet.</div>}
      </div>
    </>
  );
}

function Line({ name, value }: { name: string; value: string }) {
  return (
    <div className="flex justify-between gap-3">
      <span>{name}</span>
      <span className="text-slate-900">{value}</span>
    </div>
  );
}

function Figure({ name, value, tone: color }: { name: string; value: string; tone?: string }) {
  return (
    <div>
      <div className="text-xs text-slate-500">{name}</div>
      <div className={`text-sm font-semibold sm:text-base ${color ?? "text-slate-900"}`}>{value}</div>
    </div>
  );
}

function BillRow({ bill, tag, readOnly, onEdit }: { bill: JobBill; tag?: string; readOnly: boolean; onEdit: () => void }) {
  return (
    <button disabled={readOnly} onClick={onEdit} className="flex w-full justify-between gap-3 py-1.5 text-left text-xs text-slate-600">
      <span className="min-w-0 truncate">
        {tag && <span className="mr-1 font-semibold text-slate-500">{tag}</span>}
        {formatDay(bill.date)}
        {bill.vendor && ` · ${bill.vendor}`}
        {bill.item && ` · ${bill.item}`}
        {bill.note && ` · ${bill.note}`}
      </span>
      <span className="shrink-0 font-medium text-slate-900">{formatCents(bill.amountCents)}</span>
    </button>
  );
}

// What a bill typed into a card can be for.
interface BillTarget {
  // A line's id, or OTHER_BILL for something not on the estimate.
  value: string;
  label: string;
  kind?: string;
  vendorHint: string;
  // What is still unbilled on the line, for the one-tap fill.
  leftCents: number;
}
const OTHER_BILL = "__other__";
const KINDS = [
  ["MATERIAL", "Material"],
  ["LABOR", "Labor"],
  ["OTHER", "Other"],
] as const;

// An actual bill, for lumber, a sub's labor or anything else.
function BillForm({
  targets,
  start,
  onSave,
  bare,
  autoFocus,
}: {
  targets: BillTarget[];
  start: string;
  onSave: (body: object) => Promise<void>;
  // Inside a sheet of its own, so no box or heading of its own.
  bare?: boolean;
  autoFocus?: boolean;
}) {
  const [chosen, setChosen] = useState(start);
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(todayLocal());
  const [vendor, setVendor] = useState("");
  const [what, setWhat] = useState("");
  const [note, setNote] = useState("");
  const [picked, setPicked] = useState("MATERIAL");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const target = targets.find((t) => t.value === chosen) ?? (targets.length === 1 ? targets[0] : undefined);
  // A labor or material line already says which it is.
  const set = target?.kind === "LABOR" || target?.kind === "MATERIAL" ? target.kind : null;
  const input = "mt-1 w-full min-w-0 rounded-md border border-slate-300 bg-white px-3 py-2 text-base font-normal sm:text-sm";
  const title = "min-w-0 text-xs font-medium text-slate-600";

  return (
    <form
      className={bare ? "flex flex-col gap-2" : "flex flex-col gap-2 rounded-md border border-slate-300 p-3"}
      onSubmit={async (e) => {
        e.preventDefault();
        const amountCents = parseMoney(amount);
        if (!target) return setError("Choose what the bill is for.");
        if (!amountCents) return setError("Enter the bill amount.");
        setError(null);
        setSaving(true);
        try {
          await onSave({
            amountCents,
            date,
            // The same supplier usually sends the next bill too.
            vendor: vendor.trim() || target.vendorHint,
            kind: set ?? picked,
            item: what.trim(),
            note: note.trim(),
            ...(target.value === OTHER_BILL ? {} : { lineId: target.value }),
          });
          // Saved: the sheet closes, so the button stays off until it's gone.
        } catch (err) {
          setError((err as Error).message);
          setSaving(false);
        }
      }}
    >
      {!bare && <div className={label}>Add a bill</div>}
      {targets.length > 1 && (
        <label className={title}>
          What it's for
          <select value={chosen} onChange={(e) => setChosen(e.target.value)} className={input}>
            <option value="">Choose a line</option>
            {targets.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="grid grid-cols-2 gap-2">
        <label className={title}>
          Amount
          <input autoFocus={autoFocus} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} className={input} placeholder="0" />
        </label>
        <label className={title}>
          Date
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={input} required />
        </label>
      </div>
      {target && target.leftCents > 0 && amount.trim() === "" && (
        <button type="button" onClick={() => setAmount(centsToInputValue(target.leftCents))} className="self-start text-xs font-medium text-indigo-600">
          Fill in the {short(target.leftCents)} still unbilled
        </button>
      )}
      <label className={title}>
        Paid to
        <input value={vendor} onChange={(e) => setVendor(e.target.value)} className={input} placeholder={target?.vendorHint || "Supplier or sub"} />
      </label>
      <label className={title}>
        What it was (optional)
        <input value={what} onChange={(e) => setWhat(e.target.value)} className={input} placeholder="e.g. 2x10s, or 3 days labor" />
      </label>
      <label className={title}>
        Note (optional)
        <input value={note} onChange={(e) => setNote(e.target.value)} className={input} placeholder="Invoice number, etc." />
      </label>
      {!set && (
        <div className="flex rounded-md bg-slate-100 p-0.5" role="group" aria-label="Type of cost">
          {KINDS.map(([value, name]) => (
            <button
              key={value}
              type="button"
              onClick={() => setPicked(value)}
              aria-pressed={picked === value}
              className={`flex-1 rounded py-1.5 text-xs font-semibold ${picked === value ? "bg-indigo-600 text-white" : "text-slate-600"}`}
            >
              {name}
            </button>
          ))}
        </div>
      )}
      {error && <div className="text-xs text-rose-600">{error}</div>}
      <button disabled={saving} className="rounded-md bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
        {saving ? "Saving…" : set ? `Add ${set.toLowerCase()} bill` : "Add bill"}
      </button>
    </form>
  );
}

// The short sheet behind a line's + Bill button: just the invoice.
function QuickBill({
  title,
  phaseName,
  line,
  onSave,
  onClose,
}: {
  title: string;
  phaseName: string;
  line: JobLine;
  onSave: (body: object) => Promise<void>;
  onClose: () => void;
}) {
  const left = line.totalCents - line.totalSpentCents;
  const target: BillTarget = {
    value: line.id,
    label: title,
    kind: line.kind,
    vendorHint: line.bills[line.bills.length - 1]?.vendor ?? "",
    leftCents: left,
  };
  return (
    <Modal title="Add bill" onClose={onClose}>
      <div className="flex flex-col gap-3">
        <div>
          <div className="text-sm font-semibold text-slate-900">{title}</div>
          <div className="text-xs text-slate-500">
            {phaseName} · Estimate {short(line.totalCents)} · Billed {short(line.totalSpentCents)} · {left < 0 ? "Over" : "Left"} {short(Math.abs(left))}
          </div>
        </div>
        <BillForm
          bare
          autoFocus
          targets={[target]}
          start={line.id}
          onSave={async (body) => {
            await onSave(body);
            onClose();
          }}
        />
      </div>
    </Modal>
  );
}

// Everything about one category or line: where it stands, its bills, the next
// bill, a client payment, a sub-line and your note.
function ItemCard({
  phaseName,
  trade,
  number,
  line,
  error,
  readOnly,
  onClose,
  onEditBill,
  onAddBill,
  onPay,
  onAddSub,
  onNote,
}: {
  phaseName: string;
  trade: JobTrade;
  number: number;
  // Absent for the category's own card.
  line?: JobLine;
  error: string | null;
  readOnly: boolean;
  onClose: () => void;
  onEditBill: (bill: JobBill) => void;
  onAddBill: (body: object) => Promise<void>;
  onPay: (lineId?: string) => void;
  onAddSub: (parent?: JobLine) => void;
  onNote: (notes: string) => void;
}) {
  const own = ownLine(trade);
  const numbers = lineNumbers(trade, number);
  // The line that bills typed here land on. A category without its own line has none.
  const target = line ?? own;
  const saved = (line ? line.notes : trade.notes) ?? "";
  const [note, setNote] = useState(saved);
  // A phone doesn't always blur the box when you close the card, so a changed
  // note is also saved as the card goes away.
  const draft = useRef(saved);
  const sent = useRef(saved);
  const send = useRef(onNote);
  send.current = onNote;
  const saveNote = () => {
    if (draft.current === sent.current) return;
    sent.current = draft.current;
    send.current(draft.current);
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => saveNote, []);

  const estimate = line ? line.totalCents : trade.estimateCents;
  const spent = line ? line.totalSpentCents : trade.costCents;
  const price = line ? line.totalPriceCents : trade.priceCents;
  const paid = line ? line.totalPaidCents : trade.paidCents;
  const left = estimate - spent;
  const agreed = line?.fixedPriceCents ?? null;

  // A line shows its own bills; a category shows everything billed in it.
  const bills = line
    ? line.bills.map((bill) => ({ bill, tag: undefined as string | undefined }))
    : [
        ...trade.lines.flatMap((l) => l.bills.map((bill) => ({ bill, tag: numbers.get(l.id) }))),
        ...trade.otherBills.map((bill) => ({ bill, tag: undefined as string | undefined })),
      ];

  // Bills go on lines with nothing under them: this one, those below it, or
  // (from the category's card) any of them or something not on the estimate.
  const asTarget = (l: JobLine): BillTarget => ({
    value: l.id,
    label: `${numbers.get(l.id) ?? number} ${l.title}`,
    kind: l.kind,
    vendorHint: l.bills[l.bills.length - 1]?.vendor ?? "",
    leftCents: l.totalCents - l.totalSpentCents,
  });
  const leaves = trade.lines.filter((l) => !l.hasSubs && (!line || l.id === line.id || underAny(trade.lines, l, [line.id])));
  const targets = [...leaves.map(asTarget), ...(line ? [] : [{ value: OTHER_BILL, label: "Something not on the estimate", vendorHint: "", leftCents: 0 }])];
  const start = targets.length === 1 ? targets[0].value : !line && own && !own.hasSubs ? own.id : "";

  const changeOrders = trade.lines.some((l) => l.fixedPriceCents !== null);
  // Costs logged under something never estimated have no estimate to add to.
  const onEstimate = trade.lines.length > 0;
  const canAddSub = line ? takesSubs(trade, line) : onEstimate && !changeOrders && (!own || takesSubs(trade, own));
  const canNote = line ? agreed === null : onEstimate;
  const action = "rounded-md border border-slate-300 px-3 py-2.5 text-sm font-semibold";

  return (
    <Modal title={line ? `${numbers.get(line.id) ?? number} ${line.title}` : `${number} ${trade.name}`} onClose={onClose}>
      <div className="flex flex-col gap-3">
        <div className="text-xs text-slate-500">
          {phaseName}
          {line && ` · ${trade.name}`}
          {line?.quoted && <span className="text-emerald-700"> · ✓ Quote In</span>}
        </div>

        <div className="grid grid-cols-3 gap-2 rounded-md bg-slate-50 px-2 py-3 text-center">
          <Figure name="Estimate" value={short(estimate)} />
          <Figure name="Billed" value={short(spent)} tone={left < 0 ? "text-rose-700" : undefined} />
          <Figure name={left < 0 ? "Over" : "Left"} value={short(Math.abs(left))} tone={left < 0 ? "text-rose-700" : "text-emerald-700"} />
        </div>
        <div className="-mt-1 text-xs text-slate-600">
          Client has paid {short(paid)} of {short(price)}
          {agreed !== null && " (change order)"}
        </div>

        {error && <div className="rounded-md bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</div>}

        <div>
          <div className={label}>Bills</div>
          {bills.map(({ bill, tag }) => (
            <BillRow key={bill.id} bill={bill} tag={tag} readOnly={readOnly} onEdit={() => onEditBill(bill)} />
          ))}
          {bills.length === 0 && <div className="py-1 text-xs text-slate-500">No bills yet.</div>}
        </div>

        {!readOnly && (
          <BillForm
            targets={targets}
            start={start}
            onSave={async (body) => {
              await onAddBill(body);
              onClose();
            }}
          />
        )}

        {!readOnly && (
          <div className="flex flex-col gap-2">
            <button onClick={() => onPay(target?.id)} className={`${action} text-emerald-700`}>
              Record client payment
            </button>
            {canAddSub && (
              <button onClick={() => onAddSub(target)} className={`${action} text-indigo-600`}>
                + Add sub-line
              </button>
            )}
          </div>
        )}

        {!line && own?.notes && <div className="whitespace-pre-line text-xs text-amber-700">{own.notes}</div>}
        {canNote &&
          (readOnly ? (
            saved && <div className="whitespace-pre-line text-sm text-slate-600">{saved}</div>
          ) : (
            <label className={label}>
              Notes (only you see these)
              <textarea
                value={note}
                onChange={(e) => {
                  draft.current = e.target.value;
                  setNote(e.target.value);
                }}
                onBlur={saveNote}
                rows={3}
                className={field}
              />
              <span className="mt-1 block text-xs font-normal text-slate-500">Saves when you tap away or close the card.</span>
            </label>
          ))}
      </div>
    </Modal>
  );
}

function Buttons({ saving, onClose }: { saving: boolean; onClose: () => void }) {
  return (
    <div className="flex justify-end gap-2 pt-1">
      <button type="button" onClick={onClose} className="rounded-md border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700">
        Cancel
      </button>
      <button disabled={saving} className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
        {saving ? "Saving…" : "Save"}
      </button>
    </div>
  );
}

// Shared date-and-amount handling for both entry forms.
function useEntry(initial: { date: string; amountCents: number } | undefined, onClose: () => void) {
  const [date, setDate] = useState(initial?.date || todayLocal());
  const [amount, setAmount] = useState(initial ? centsToInputValue(initial.amountCents) : "");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function submit(send: (amountCents: number) => Promise<void>) {
    setError(null);
    const cents = parseMoney(amount);
    if (!cents) return setError("Enter an amount greater than zero.");
    setSaving(true);
    try {
      await send(cents);
      onClose();
    } catch (e) {
      setError((e as Error).message);
      setSaving(false);
    }
  }

  const fields = (
    <div className="grid grid-cols-2 gap-3">
      <label className={label}>
        Amount
        <input inputMode="decimal" autoFocus value={amount} onChange={(e) => setAmount(e.target.value)} className={field} placeholder="0.00" />
      </label>
      <label className={label}>
        Date
        <input type="date" required value={date} onChange={(e) => setDate(e.target.value)} className={field} />
      </label>
    </div>
  );
  return { date, fields, error, saving, submit };
}

const OTHER_CATEGORY = "__other__";

function CostModal({
  job,
  entry,
  preset,
  onClose,
  onSubmit,
}: {
  job: Job;
  entry?: JobCost;
  preset?: Preset;
  onClose: () => void;
  onSubmit: (body: object) => Promise<void>;
}) {
  const form = useEntry(entry, onClose);
  const [phaseId, setPhaseId] = useState(entry?.phaseId ?? preset?.phaseId ?? "");
  const [categoryId, setCategoryId] = useState(entry?.categoryId ?? preset?.categoryId ?? "");
  const [kind, setKind] = useState(entry?.kind ?? "MATERIAL");
  const [vendor, setVendor] = useState(entry?.vendor ?? "");
  const [note, setNote] = useState(entry?.note ?? "");
  const [lineId, setLineId] = useState(entry?.lineId ?? preset?.lineId ?? "");
  // "Other" lets a category be typed in; an item can be named when it isn't on the estimate.
  const [newCategory, setNewCategory] = useState("");
  const [item, setItem] = useState(entry?.item ?? "");
  const trades = job.phases.find((p) => p.id === phaseId)?.trades ?? [];
  const chosen = trades.findIndex((t) => t.categoryId === categoryId);
  const lines = trades[chosen]?.lines ?? [];
  const numbers = trades[chosen] ? lineNumbers(trades[chosen], chosen + 1) : new Map<string, string>();
  const typing = categoryId === OTHER_CATEGORY;

  return (
    <Modal title={entry ? "Edit cost" : "Add cost"} onClose={onClose}>
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          form.submit((amountCents) => {
            if (typing && !newCategory.trim()) return Promise.reject(new Error("Type the new category's name."));
            return onSubmit({
              date: form.date,
              amountCents,
              phaseId: phaseId || null,
              categoryId: typing ? null : categoryId || null,
              newCategory: typing ? newCategory.trim() : null,
              lineId: lineId || null,
              item,
              kind,
              vendor,
              note,
            });
          });
        }}
      >
        {form.fields}
        <label className={label}>
          Phase
          <select
            value={phaseId}
            onChange={(e) => {
              setPhaseId(e.target.value);
              setCategoryId("");
              setLineId("");
            }}
            className={field}
          >
            <option value="">Not assigned</option>
            {job.phases.map((p, n) => (
              <option key={p.id} value={p.id}>
                {phaseLabel(n, p.name)}
              </option>
            ))}
          </select>
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className={label}>
            Category
            <select
              value={categoryId}
              onChange={(e) => {
                setCategoryId(e.target.value);
                setLineId("");
              }}
              className={field}
              disabled={!phaseId}
            >
              <option value="">—</option>
              {trades.map((t, i) => (
                <option key={t.categoryId} value={t.categoryId}>
                  {i + 1}. {t.name}
                </option>
              ))}
              <option value={OTHER_CATEGORY}>Other…</option>
            </select>
          </label>
          <label className={label}>
            Type
            <select value={kind} onChange={(e) => setKind(e.target.value)} className={field}>
              <option value="MATERIAL">Material</option>
              <option value="LABOR">Labor</option>
              <option value="OTHER">Other</option>
            </select>
          </label>
        </div>
        {!phaseId && <div className="-mt-1 text-xs text-slate-500">Choose a phase to pick a category.</div>}
        {typing && (
          <label className={label}>
            New category name
            <input autoFocus value={newCategory} onChange={(e) => setNewCategory(e.target.value)} className={field} placeholder="e.g. Well Water" />
          </label>
        )}
        {lines.length > 0 && (
          <label className={label}>
            Estimate line
            <select value={lineId} onChange={(e) => setLineId(e.target.value)} className={field}>
              <option value="">Not on the estimate</option>
              {lines.map((l) => (
                <option key={l.id} value={l.id}>
                  {"↳ ".repeat(l.depth)}
                  {numbers.get(l.id) ?? chosen + 1} {l.title}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className={label}>
          What it was (optional)
          <input value={item} onChange={(e) => setItem(e.target.value)} className={field} placeholder="e.g. 2x10s, or 3 days labor" />
        </label>
        <label className={label}>
          Paid to
          <input value={vendor} onChange={(e) => setVendor(e.target.value)} className={field} placeholder="Sub or supplier" />
        </label>
        <label className={label}>
          Note
          <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} className={field} />
        </label>
        {form.error && <div className="text-sm text-rose-600">{form.error}</div>}
        <Buttons saving={form.saving} onClose={onClose} />
      </form>
    </Modal>
  );
}

function PaymentModal({
  job,
  entry,
  preset,
  onClose,
  onSubmit,
}: {
  job: Job;
  entry?: JobPayment;
  preset?: Preset;
  onClose: () => void;
  onSubmit: (body: object) => Promise<void>;
}) {
  const form = useEntry(entry, onClose);
  const [phaseId, setPhaseId] = useState(entry?.phaseId ?? preset?.phaseId ?? "");
  const [lineIds, setLineIds] = useState<string[]>(() =>
    chosenLines(
      job.phases.find((p) => p.id === (entry?.phaseId ?? preset?.phaseId)),
      entry ?? { categoryId: preset?.categoryId, lineIds: preset?.lineId ? [preset.lineId] : undefined },
    ),
  );
  const [listOpen, setListOpen] = useState(lineIds.length > 0);
  const [note, setNote] = useState(entry?.note ?? "");
  const phase = job.phases.find((p) => p.id === phaseId);
  const lines = phase?.trades.flatMap((t, i) => {
    const numbers = lineNumbers(t, i + 1);
    return t.lines.map((l) => ({ ...l, trade: t.name, number: numbers.get(l.id) ?? String(i + 1) }));
  }) ?? [];
  const picked = lines.filter((l) => lineIds.includes(l.id));
  // Ticking a main line covers its sub-lines; count each only once.
  const pickedOwed = lines
    .filter((l) => lineIds.includes(l.id) || underAny(lines, l, lineIds))
    .reduce((sum, l) => sum + Math.max(0, l.priceCents - l.paidCents), 0);

  return (
    <Modal title={entry ? "Edit payment" : "Record payment"} onClose={onClose}>
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          form.submit((amountCents) =>
            onSubmit({ date: form.date, amountCents, phaseId: phaseId || null, lineIds: picked.map((l) => l.id), note }),
          );
        }}
      >
        {form.fields}
        <label className={label}>
          Phase
          <select
            value={phaseId}
            onChange={(e) => {
              setPhaseId(e.target.value);
              setLineIds([]);
              setListOpen(false);
            }}
            className={field}
          >
            <option value="">Automatic (oldest unpaid first)</option>
            {job.phases.map((p, n) => (
              <option key={p.id} value={p.id}>
                {phaseLabel(n, p.name)} — owes {formatCents(p.owedCents)}
              </option>
            ))}
          </select>
        </label>
        {phase && (
          <div>
            <div className={label}>Line items (optional)</div>
            <button
              type="button"
              onClick={() => setListOpen((v) => !v)}
              aria-expanded={listOpen}
              className="mt-1 flex w-full items-center justify-between rounded-md border border-slate-300 px-3 py-2 text-left text-sm text-slate-700"
            >
              <span>{picked.length ? `${picked.length} selected · owes ${formatCents(pickedOwed)}` : "Whole phase"}</span>
              <span>{listOpen ? "▴" : "▾"}</span>
            </button>
            {listOpen && (
              <div className="mt-1 max-h-60 overflow-y-auto rounded-md border border-slate-200">
                {lines.map((l) => (
                  <label key={l.id} className={`flex items-start gap-3 border-b border-slate-100 py-2 pr-3 ${l.depth === 2 ? "pl-14" : l.depth === 1 ? "pl-9" : "pl-3"}`}>
                    <input
                      type="checkbox"
                      className="mt-0.5 h-5 w-5 shrink-0"
                      checked={lineIds.includes(l.id) || underAny(lines, l, lineIds)}
                      disabled={underAny(lines, l, lineIds)}
                      onChange={(e) => setLineIds((ids) => (e.target.checked ? [...ids, l.id] : ids.filter((x) => x !== l.id)))}
                    />
                    <span className="min-w-0 flex-1 text-sm text-slate-800">
                      {l.number} {l.title}
                      <span className="block text-xs text-slate-500">{l.trade}</span>
                    </span>
                    <span className="shrink-0 text-right text-xs text-slate-600">
                      {l.totalPriceCents === 0 ? "not priced" : l.totalPaidCents >= l.totalPriceCents ? "paid" : `owes ${formatCents(l.totalPriceCents - l.totalPaidCents)}`}
                    </span>
                  </label>
                ))}
                {lines.length === 0 && <div className="px-3 py-2 text-sm text-slate-500">This phase has no line items.</div>}
              </div>
            )}
          </div>
        )}
        <label className={label}>
          Note
          <input value={note} onChange={(e) => setNote(e.target.value)} className={field} placeholder="e.g. Check #1042" />
        </label>
        <div className="text-xs text-slate-500">
          {picked.length
            ? "Anything beyond the selected lines goes to the rest of this phase, then the next."
            : phaseId
              ? "Applies to this phase. Anything beyond it carries into the next."
              : "Fills the earliest unpaid work first."}
        </div>
        {form.error && <div className="text-sm text-rose-600">{form.error}</div>}
        <Buttons saving={form.saving} onClose={onClose} />
      </form>
    </Modal>
  );
}
