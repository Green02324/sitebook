// Money actually spent and received on a phased job. Costs and payments are
// separate tabs; costs drill down from phase to category to line.

import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate, useOutletContext, useSearchParams } from "react-router-dom";
import { api } from "../../api";
import { useView, withViewParams } from "../../context/ViewContext";
import { Modal } from "../../components/Modal";
import { centsToInputValue, formatCents, parseMoney } from "../../lib/money";
import { formatDay, todayLocal } from "../../lib/consulting";
import { phaseLabel } from "../../lib/phase";
import { lineNumbers, ownLine, underAny } from "../../lib/lines";
import type { ProjectDetailContext } from "../ProjectDetail";
import type { Job, JobBill, JobCost, JobPayment, JobPhase, JobTrade } from "../../types";

const card = "rounded-lg border border-slate-200 bg-white";
const field = "mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-base sm:text-sm";
const label = "text-sm font-medium text-slate-700";

const signed = (cents: number) => (cents < 0 ? `-${formatCents(-cents)}` : formatCents(cents));
const tone = (cents: number) => (cents < 0 ? "text-rose-700" : "text-emerald-700");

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
  const [job, setJob] = useState<Job | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cost, setCost] = useState<{ entry?: JobCost; preset?: Preset } | null>(null);
  const [payment, setPayment] = useState<{ entry?: JobPayment; preset?: Preset } | null>(null);
  // Where you are lives in the address, so the phone's back gesture steps out
  // of a category instead of leaving the page.
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const tab = params.get("tab") === "payments" ? "payments" : "costs";
  const phaseId = params.get("phase");
  const categoryId = params.get("cat");

  useEffect(() => {
    api
      .get<Job>(withViewParams(base, view))
      .then(setJob)
      .catch((e) => setError((e as Error).message));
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

  if (!job) return <div className="text-sm text-slate-500">{error ?? "Loading…"}</div>;

  const phaseIndex = job.phases.findIndex((p) => p.id === phaseId);
  const phase = job.phases[phaseIndex];
  const trade = phase?.trades.find((t) => t.categoryId === categoryId);

  const modals = (
    <>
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
    </>
  );

  // One category, on its own screen.
  if (phase && trade) {
    return (
      <div className="flex flex-col gap-3">
        <button
          // Same step as the back gesture when we got here from the list.
          onClick={() => (location.state?.fromList ? navigate(-1) : setParams({ open: phase.id }, { replace: true }))}
          className="self-start py-1 text-sm font-medium text-indigo-600"
        >
          ‹ {phaseLabel(phaseIndex, phase.name)}
        </button>
        {error && <div className="rounded-md bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</div>}
        <CategoryBills
          key={`${phase.id}:${trade.categoryId}`}
          trade={trade}
          number={phase.trades.indexOf(trade) + 1}
          readOnly={readOnly}
          onCost={() => setCost({ preset: { phaseId: phase.id, categoryId: trade.categoryId } })}
          onEditBill={(bill) => setCost({ entry: job.costs.find((c) => c.id === bill.id) })}
          onQuickBill={async (lineId, amountCents, vendor) =>
            setJob(await api.post<Job>(`${base}/costs`, { lineId, amountCents, vendor, date: todayLocal() }))
          }
        />
        {modals}
      </div>
    );
  }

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
          startOpen={params.get("open")}
          onOpen={(phase, category) => {
            // Remember the open phase on the list's own history entry first.
            setParams({ open: phase }, { replace: true });
            setParams({ phase, cat: category }, { state: { fromList: true } });
          }}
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
      {modals}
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

function CostsTab({
  job,
  readOnly,
  startOpen,
  onOpen,
  onCost,
  onEdit,
  onDelete,
}: {
  job: Job;
  readOnly: boolean;
  startOpen: string | null;
  onOpen: (phaseId: string, categoryId: string) => void;
  onCost: (preset: Preset) => void;
  onEdit: (entry: JobCost) => void;
  onDelete: (id: string) => void;
}) {
  const [open, setOpen] = useState<Record<string, boolean>>(startOpen ? { [startOpen]: true } : {});
  // Categories with nothing estimated or billed stay out of the way.
  const [showEmpty, setShowEmpty] = useState<Record<string, boolean>>({});
  const [showAll, setShowAll] = useState(false);
  const t = job.totals;
  const returnedTo = useRef<HTMLDivElement>(null);
  useEffect(() => {
    returnedTo.current?.scrollIntoView({ block: "center" });
  }, []);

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
          const isOpen = open[phase.id] ?? false;
          const used = phase.trades.filter((x) => x.estimateCents > 0 || x.costCents > 0 || x.priceCents > 0);
          const trades = showEmpty[phase.id] ? phase.trades : used;
          const empty = phase.trades.length - used.length;
          return (
            <div key={phase.id} ref={phase.id === startOpen ? returnedTo : undefined}>
              <button
                onClick={() => setOpen((o) => ({ ...o, [phase.id]: !isOpen }))}
                aria-expanded={isOpen}
                className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left"
              >
                <span className="min-w-0 text-sm font-semibold text-slate-900">
                  {isOpen ? "▾" : "▸"} {phaseLabel(index, phase.name)}
                </span>
                <Billed spent={phase.costCents} estimate={phase.estimateCents} />
              </button>
              {isOpen && (
                <div className="border-t border-slate-100 bg-slate-50">
                  {trades.map((trade) => (
                    <button
                      key={trade.categoryId}
                      onClick={() => onOpen(phase.id, trade.categoryId)}
                      className="flex w-full items-center justify-between gap-3 border-b border-slate-100 py-3 pl-8 pr-4 text-left"
                    >
                      <span className="min-w-0 text-sm text-slate-800">
                        <span className="mr-2 font-semibold text-slate-500">{phase.trades.indexOf(trade) + 1}</span>
                        {trade.name}
                      </span>
                      <span className="flex items-center gap-3">
                        <Billed spent={trade.costCents} estimate={trade.estimateCents} />
                        <span className="text-slate-400">›</span>
                      </span>
                    </button>
                  ))}
                  {trades.length === 0 && <div className="py-3 pl-8 text-sm text-slate-500">Nothing estimated in this phase.</div>}
                  <div className="flex flex-wrap gap-x-5 py-2 pl-8 pr-4 text-xs font-medium">
                    {empty > 0 && (
                      <button onClick={() => setShowEmpty((s) => ({ ...s, [phase.id]: !s[phase.id] }))} className="py-1 text-slate-600">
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

function BillRow({ bill, readOnly, onEdit }: { bill: JobBill; readOnly: boolean; onEdit: () => void }) {
  return (
    <button disabled={readOnly} onClick={onEdit} className="flex w-full justify-between gap-3 py-1.5 text-left text-xs text-slate-600">
      <span className="min-w-0 truncate">
        {formatDay(bill.date)}
        {bill.vendor && ` · ${bill.vendor}`}
        {bill.item && ` · ${bill.item}`}
        {bill.note && ` · ${bill.note}`}
      </span>
      <span className="shrink-0 font-medium text-slate-900">{formatCents(bill.amountCents)}</span>
    </button>
  );
}

// An empty box that is ready again as soon as a bill is saved.
function NextBill({ title, vendorHint, onSave }: { title: string; vendorHint: string; onSave: (amountCents: number, vendor: string) => Promise<void> }) {
  const [amount, setAmount] = useState("");
  const [vendor, setVendor] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  return (
    <form
      className="mt-2 flex flex-wrap items-center gap-2"
      onSubmit={async (e) => {
        e.preventDefault();
        const cents = parseMoney(amount);
        if (!cents) return setError("Enter the bill amount.");
        setError(null);
        setSaving(true);
        try {
          await onSave(cents, vendor.trim() || vendorHint);
          setAmount("");
          setVendor("");
        } catch (err) {
          setError((err as Error).message);
        } finally {
          setSaving(false);
        }
      }}
    >
      <div className="w-24 shrink-0">
        <input
          inputMode="decimal"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          className="w-full rounded-md border border-slate-300 bg-white px-2 py-2 text-right text-base sm:text-sm"
          placeholder="Bill $"
          aria-label={`Bill amount for ${title}`}
        />
      </div>
      <div className="min-w-0 flex-1">
        <input
          value={vendor}
          onChange={(e) => setVendor(e.target.value)}
          className="w-full rounded-md border border-slate-300 bg-white px-2 py-2 text-base sm:text-sm"
          placeholder={vendorHint || "Paid to"}
          aria-label={`Paid to for ${title}`}
        />
      </div>
      <button disabled={saving || !amount} className="shrink-0 rounded-md bg-indigo-600 px-3 py-2 text-xs font-semibold text-white disabled:opacity-40">
        {saving ? "…" : "Add"}
      </button>
      {error && <span className="w-full text-xs text-rose-600">{error}</span>}
    </form>
  );
}

// A category's numbered lines, one row each. Only the line you tap opens, so
// there's never more than one entry box on screen.
function CategoryBills({
  trade,
  number,
  readOnly,
  onCost,
  onEditBill,
  onQuickBill,
}: {
  trade: JobTrade;
  number: number;
  readOnly: boolean;
  onCost: () => void;
  onEditBill: (bill: JobBill) => void;
  onQuickBill: (lineId: string, amountCents: number, vendor: string) => Promise<void>;
}) {
  const own = ownLine(trade);
  const numbers = lineNumbers(trade, number);
  const listed = trade.lines.filter((l) => l.id !== own?.id);
  // A single thing to price needs no tap to get at its entry box.
  const [openId, setOpenId] = useState<string | null>(listed.length === 1 && !own ? listed[0].id : null);
  const [showAll, setShowAll] = useState(false);
  const live = trade.lines.filter((l) => l.depth === 0 && (l.totalCents > 0 || l.totalSpentCents > 0 || l.fixedPriceCents !== null)).map((l) => l.id);
  const used = listed.filter((l) => own || live.includes(l.id) || underAny(trade.lines, l, live));
  const lines = showAll ? listed : used;
  const hidden = listed.length - used.length;
  const left = trade.estimateCents - trade.costCents;
  const top = useRef<HTMLDivElement>(null);
  useEffect(() => {
    top.current?.scrollIntoView({ block: "nearest" });
  }, []);

  // Lines sit in from the category's name, and sub-lines further again.
  const indent = (line: JobTrade["lines"][number]) => {
    const level = own ? line.depth : line.depth + 1;
    return level >= 3 ? "pl-16" : level === 2 ? "pl-12" : "pl-8";
  };

  const bills = (line: JobTrade["lines"][number]) => (
    <>
      {line.bills.map((bill) => (
        <BillRow key={bill.id} bill={bill} readOnly={readOnly} onEdit={() => onEditBill(bill)} />
      ))}
      {line.hasSubs ? (
        <div className="py-1 text-xs text-slate-500">Add bills on its sub-lines.</div>
      ) : (
        !readOnly && (
          // The same supplier usually sends the next bill too.
          <NextBill
            title={line.title}
            vendorHint={line.bills[line.bills.length - 1]?.vendor ?? ""}
            onSave={(amountCents, vendor) => onQuickBill(line.id, amountCents, vendor)}
          />
        )
      )}
    </>
  );

  return (
    <>
      <div ref={top} className={`${card} scroll-mt-12 px-4 py-3`}>
        <div className="flex items-center justify-between gap-3">
          <h2 className="min-w-0 text-lg font-semibold text-slate-900">
            <span className="mr-2 font-semibold text-slate-500">{number}</span>
            {trade.name}
          </h2>
          <Billed spent={trade.costCents} estimate={trade.estimateCents} />
        </div>
        {trade.costCents > 0 && (
          <div className={`text-right text-xs ${left < 0 ? "font-semibold text-rose-700" : "text-slate-500"}`}>
            {short(Math.abs(left))} {left < 0 ? "over" : "left"}
          </div>
        )}
      </div>

      <div className={`${card} divide-y divide-slate-100`}>
        {own && (!own.hasSubs || own.bills.length > 0) && <div className="px-4 py-3">{bills(own)}</div>}
        {lines.map((line) => {
          const isOpen = openId === line.id;
          return (
            <div key={line.id} className={isOpen ? "bg-slate-50" : ""}>
              <button
                onClick={() => setOpenId(isOpen ? null : line.id)}
                aria-expanded={isOpen}
                className={`flex w-full items-center justify-between gap-3 py-3 pr-4 text-left ${
                  indent(line)
                }`}
              >
                <span className="min-w-0 text-sm text-slate-800">
                  <span className="mr-2 font-semibold text-slate-500">{numbers.get(line.id)}</span>
                  {line.title}
                  {line.quoted && <span className="ml-1 text-emerald-700" title="Quote In">✓</span>}
                </span>
                <Billed spent={line.totalSpentCents} estimate={line.totalCents} />
              </button>
              {isOpen && <div className={`pb-3 pr-4 ${indent(line)}`}>{bills(line)}</div>}
            </div>
          );
        })}
        {trade.otherBills.length > 0 && (
          <div className="px-4 py-3">
            <div className="text-sm font-medium text-slate-800">Not on the estimate</div>
            {trade.otherBills.map((bill) => (
              <BillRow key={bill.id} bill={bill} readOnly={readOnly} onEdit={() => onEditBill(bill)} />
            ))}
          </div>
        )}
      </div>

      <div className="flex flex-wrap gap-x-5 text-sm font-medium">
        {hidden > 0 && (
          <button onClick={() => setShowAll((v) => !v)} className="py-1 text-slate-600">
            {showAll ? "Hide unpriced lines" : `Show ${hidden} unpriced line${hidden > 1 ? "s" : ""}`}
          </button>
        )}
        {!readOnly && (
          <button onClick={onCost} className="py-1 text-indigo-600">
            + Bill not on the estimate
          </button>
        )}
      </div>
    </>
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
              item: lineId ? null : item,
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
        {!lineId && (
          <label className={label}>
            Material or item (optional)
            <input value={item} onChange={(e) => setItem(e.target.value)} className={field} placeholder="e.g. Joist hangers" />
          </label>
        )}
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
      entry ?? { categoryId: preset?.categoryId },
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
