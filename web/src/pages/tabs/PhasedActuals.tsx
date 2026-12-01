// Money actually spent and received on a phased job, with a live balance and
// profit or loss for each phase.

import { useEffect, useState } from "react";
import { useOutletContext } from "react-router-dom";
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
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [cost, setCost] = useState<{ entry?: JobCost; preset?: Preset } | null>(null);
  const [payment, setPayment] = useState<{ entry?: JobPayment; preset?: Preset } | null>(null);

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
  const t = job.totals;

  return (
    <div className="flex flex-col gap-3">
      <div className={`${card} p-4`}>
        <div className="grid grid-cols-3 gap-2 text-center">
          <Figure name="Client price" value={formatCents(t.priceCents)} />
          <Figure name="Funds received" value={formatCents(t.receivedCents)} tone="text-emerald-700" />
          <Figure name="Still owed" value={formatCents(t.owedCents)} tone="text-amber-700" />
          <Figure name="Billed" value={formatCents(t.costCents)} tone="text-rose-700" />
          <Figure name={t.cashCents < 0 ? "Short" : "Still available"} value={formatCents(Math.abs(t.cashCents))} tone={tone(t.cashCents)} />
          <Figure name="Profit if no more costs" value={signed(t.projectedCents)} tone={tone(t.projectedCents)} />
        </div>
        {t.creditCents > 0 && <div className="mt-2 text-xs text-emerald-700">Client has paid {formatCents(t.creditCents)} more than the price.</div>}
      </div>

      {!readOnly && (
        <div className="grid grid-cols-2 gap-3">
          <button onClick={() => setCost({})} className="rounded-md bg-indigo-600 px-4 py-3 text-sm font-semibold text-white">
            Add cost
          </button>
          <button onClick={() => setPayment({})} className="rounded-md bg-emerald-600 px-4 py-3 text-sm font-semibold text-white">
            Record payment
          </button>
        </div>
      )}

      {error && <div className="rounded-md bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</div>}

      {job.phases.map((phase, index) => {
        const isOpen = open[phase.id] ?? false;
        const paidShare = phase.priceCents ? Math.min(100, (phase.paidCents / phase.priceCents) * 100) : 0;
        return (
          <div key={phase.id} className={card}>
            <button onClick={() => setOpen((o) => ({ ...o, [phase.id]: !isOpen }))} className="block w-full px-4 py-3 text-left" aria-expanded={isOpen}>
              <span className="flex items-center justify-between gap-3">
                <span className="font-semibold text-slate-900">
                  {isOpen ? "▾" : "▸"} {phaseLabel(index, phase.name)}
                </span>
                <span className="shrink-0 text-sm font-semibold text-slate-900">{formatCents(phase.priceCents)}</span>
              </span>
              <span className="mt-2 block h-1.5 overflow-hidden rounded-full bg-slate-200">
                <span className="block h-full bg-emerald-400" style={{ width: `${paidShare}%` }} />
              </span>
              <span className="mt-1 block text-xs text-slate-500">
                {phase.owedCents > 0 ? `Client still owes ${formatCents(phase.owedCents)}` : phase.priceCents > 0 ? "Client has paid this phase" : "Not priced"}
              </span>
              <span className="mt-2 grid grid-cols-3 gap-2 text-center">
                <Figure name="Funds received" value={formatCents(phase.paidCents)} />
                <Figure name="Billed" value={formatCents(phase.costCents)} />
                <Figure
                  name={phase.cashCents < 0 ? "Short" : "Still available"}
                  value={formatCents(Math.abs(phase.cashCents))}
                  tone={tone(phase.cashCents)}
                />
              </span>
            </button>

            {isOpen && (
              <PhaseDetail
                phase={phase}
                readOnly={readOnly}
                onCost={(categoryId) => setCost({ preset: { phaseId: phase.id, categoryId } })}
                onPay={(categoryId) => setPayment({ preset: { phaseId: phase.id, categoryId } })}
                onEditBill={(bill) => setCost({ entry: job.costs.find((c) => c.id === bill.id) })}
                onQuickBill={async (lineId, amountCents, vendor) =>
                  setJob(await api.post<Job>(`${base}/costs`, { lineId, amountCents, vendor, date: todayLocal() }))
                }
              />
            )}
          </div>
        );
      })}
      {t.unassignedCostCents > 0 && (
        <div className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-800">
          {formatCents(t.unassignedCostCents)} of costs aren't assigned to a phase. Tap them below to assign one.
        </div>
      )}

      {job.schedule.length > 0 && (
        <>
          <h2 className="mt-2 text-lg font-semibold text-slate-900">Draws</h2>
          <div className={`${card} divide-y divide-slate-100`}>
            {job.schedule.map((s) => (
              <div key={s.id} className="flex items-center justify-between gap-3 px-4 py-3">
                <div>
                  <div className="text-sm font-medium text-slate-800">{s.label}</div>
                  <div className="text-xs text-slate-500">{s.dueWhen}</div>
                </div>
                <div className="text-right">
                  <div className="text-sm font-semibold text-slate-900">{formatCents(s.dueCents)}</div>
                  <div className={`text-xs ${s.dueCents > 0 && s.receivedCents >= s.dueCents ? "text-emerald-700" : "text-slate-500"}`}>
                    {s.dueCents > 0 && s.receivedCents >= s.dueCents ? "Paid" : s.receivedCents > 0 ? `${formatCents(s.receivedCents)} received` : "Not received"}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      <h2 className="mt-2 text-lg font-semibold text-slate-900">Payments received</h2>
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
                <button onClick={() => setPayment({ entry: p })} className="text-indigo-600">
                  Edit
                </button>
                <button onClick={() => remove(`/payments/${p.id}`, "Delete this payment?")} className="text-rose-600">
                  Delete
                </button>
              </div>
            )}
          </div>
        ))}
        {job.payments.length === 0 && <div className="px-4 py-4 text-sm text-slate-500">No payments yet.</div>}
      </div>

      <h2 className="mt-2 text-lg font-semibold text-slate-900">Costs paid</h2>
      <div className={`${card} divide-y divide-slate-100`}>
        {job.costs.map((c) => (
          <div key={c.id} className="px-4 py-3">
            <div className="flex justify-between gap-3">
              <span className="text-sm font-medium text-slate-800">
                {formatDay(c.date)}
                {c.vendor && <span className="text-slate-500"> · {c.vendor}</span>}
              </span>
              <span className="text-sm font-semibold text-rose-700">{formatCents(c.amountCents)}</span>
            </div>
            <div className="text-xs text-slate-600">{c.appliedTo}</div>
            {(c.item || c.note) && <div className="whitespace-pre-line text-xs text-slate-500">{[c.item, c.note].filter(Boolean).join(" — ")}</div>}
            {!readOnly && (
              <div className="mt-1 flex gap-4 text-xs font-medium">
                <button onClick={() => setCost({ entry: c })} className="text-indigo-600">
                  Edit
                </button>
                <button onClick={() => remove(`/costs/${c.id}`, "Delete this cost?")} className="text-rose-600">
                  Delete
                </button>
              </div>
            )}
          </div>
        ))}
        {job.costs.length === 0 && <div className="px-4 py-4 text-sm text-slate-500">No costs yet.</div>}
      </div>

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

function PhaseDetail({
  phase,
  readOnly,
  onCost,
  onPay,
  onEditBill,
  onQuickBill,
}: {
  phase: JobPhase;
  readOnly: boolean;
  onCost: (categoryId?: string) => void;
  onPay: (categoryId?: string) => void;
  onEditBill: (bill: JobBill) => void;
  onQuickBill: (lineId: string, amountCents: number, vendor: string) => Promise<void>;
}) {
  return (
    <div className="border-t border-slate-100 pb-3">
      {phase.trades.map((trade) => (
        <TradeBills
          key={trade.categoryId}
          trade={trade}
          readOnly={readOnly}
          onCost={() => onCost(trade.categoryId)}
          onPay={() => onPay(trade.categoryId)}
          onEditBill={onEditBill}
          onQuickBill={onQuickBill}
        />
      ))}
      <div className="flex flex-col gap-1 border-t border-slate-200 px-4 pt-2 text-xs text-slate-600">
        <div className="flex justify-between">
          <span>Client owes on this phase</span>
          <span>{formatCents(phase.owedCents)}</span>
        </div>
        <div className="flex justify-between">
          <span>{phase.cashCents < 0 ? "Short (billed beyond funds received)" : "Funds still available"}</span>
          <span className={tone(phase.cashCents)}>{formatCents(Math.abs(phase.cashCents))}</span>
        </div>
        <div className="flex justify-between">
          <span>Profit if no more costs</span>
          <span className={tone(phase.projectedCents)}>{signed(phase.projectedCents)}</span>
        </div>
      </div>
      {!readOnly && (
        <div className="flex gap-2 px-4 pt-2">
          <button onClick={() => onCost()} className="flex-1 rounded-md border border-slate-300 px-3 py-2 text-xs font-medium text-slate-700">
            Add cost to phase
          </button>
          <button onClick={() => onPay()} className="flex-1 rounded-md border border-slate-300 px-3 py-2 text-xs font-medium text-slate-700">
            Apply payment to phase
          </button>
        </div>
      )}
    </div>
  );
}

// "left" while there's room in the estimate, "over" once there isn't.
function Remaining({ estimate, spent }: { estimate: number; spent: number }) {
  if (!spent) return <span className="text-slate-500">Estimate {formatCents(estimate)}</span>;
  const left = estimate - spent;
  return (
    <span className="text-slate-500">
      of {formatCents(estimate)} ·{" "}
      <span className={left < 0 ? "font-semibold text-rose-700" : "text-emerald-700"}>
        {formatCents(Math.abs(left))} {left < 0 ? "over" : "left"}
      </span>
    </span>
  );
}

function BillRow({ bill, readOnly, onEdit }: { bill: JobBill; readOnly: boolean; onEdit: () => void }) {
  return (
    <button disabled={readOnly} onClick={onEdit} className="flex w-full justify-between gap-3 py-1 text-left text-xs text-slate-600">
      <span className="min-w-0 truncate">
        {formatDay(bill.date)}
        {bill.vendor && ` · ${bill.vendor}`}
        {bill.item && ` · ${bill.item}`}
        {bill.note && ` · ${bill.note}`}
      </span>
      <span className="shrink-0 font-medium text-slate-800">{formatCents(bill.amountCents)}</span>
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
      className="mt-1 flex items-center gap-2"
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
          className="w-full rounded-md border border-slate-300 px-2 py-1.5 text-right text-base sm:text-sm"
          placeholder="Bill $"
          aria-label={`Bill amount for ${title}`}
        />
      </div>
      <div className="min-w-0 flex-1">
        <input
          value={vendor}
          onChange={(e) => setVendor(e.target.value)}
          className="w-full rounded-md border border-slate-300 px-2 py-1.5 text-base sm:text-sm"
          placeholder={vendorHint || "Paid to"}
          aria-label={`Paid to for ${title}`}
        />
      </div>
      <button disabled={saving || !amount} className="shrink-0 rounded-md bg-indigo-600 px-3 py-2 text-xs font-semibold text-white disabled:opacity-40">
        {saving ? "…" : "Add"}
      </button>
      {error && <span className="text-xs text-rose-600">{error}</span>}
    </form>
  );
}

function TradeBills({
  trade,
  readOnly,
  onCost,
  onPay,
  onEditBill,
  onQuickBill,
}: {
  trade: JobTrade;
  readOnly: boolean;
  onCost: () => void;
  onPay: () => void;
  onEditBill: (bill: JobBill) => void;
  onQuickBill: (lineId: string, amountCents: number, vendor: string) => Promise<void>;
}) {
  const [showAll, setShowAll] = useState(false);
  // Lines nobody priced or billed stay folded away until asked for.
  // Anything under a line shows whenever the line above it does.
  const live = trade.lines.filter((l) => l.depth === 0 && (l.totalCents > 0 || l.totalSpentCents > 0)).map((l) => l.id);
  const used = trade.lines.filter((l) => live.includes(l.id) || underAny(trade.lines, l, live));
  const lines = showAll ? trade.lines : used;
  const hidden = trade.lines.length - used.length;
  const numbers = lineNumbers(trade);
  const spentOn = (kind: string) => trade.lines.filter((l) => l.kind === kind).reduce((sum, l) => sum + l.spentCents, 0);
  const labor = spentOn("LABOR");
  const material = spentOn("MATERIAL");

  return (
    <div className="border-b border-slate-100">
      <div className="bg-slate-50 px-4 py-2">
        <div className="flex items-baseline justify-between gap-3">
          <span className="text-sm font-semibold text-slate-900">{trade.name}</span>
          <span className="text-sm font-semibold text-slate-900">{formatCents(trade.costCents)} spent</span>
        </div>
        <div className="flex flex-wrap justify-between gap-x-3 text-xs">
          <Remaining estimate={trade.estimateCents} spent={trade.costCents} />
          <span className="text-emerald-700">Funds received {formatCents(trade.paidCents)}</span>
        </div>
        {(labor > 0 || material > 0) && (
          <div className="text-xs text-slate-500">
            Labor {formatCents(labor)} · Material {formatCents(material)}
          </div>
        )}
      </div>

      {lines.map((line) => (
        <div key={line.id} className={`border-t border-slate-100 py-2 pr-4 ${line.depth === 2 ? "ml-10 border-l-2 border-l-slate-200 pl-3" : line.depth === 1 ? "ml-5 border-l-2 border-l-slate-200 pl-3" : "pl-4"}`}>
          {line.id === ownLine(trade)?.id ? (
            // The trade heading already says all of this.
            line.quoted && <div className="text-xs font-semibold text-emerald-700">✓ Quote In</div>
          ) : (
            <>
              <div className="flex items-baseline justify-between gap-3">
                <span className="min-w-0 text-sm text-slate-800">
                  <span className="mr-1 font-semibold text-slate-500">{numbers.get(line.id)}</span>
                  {line.title}
                  {line.quoted && <span className="ml-2 text-xs font-semibold text-emerald-700">✓ Quote In</span>}
                </span>
                <span className="shrink-0 text-sm font-medium text-slate-900">{line.totalSpentCents ? formatCents(line.totalSpentCents) : ""}</span>
              </div>
              <div className="text-right text-xs">
                <Remaining estimate={line.totalCents} spent={line.totalSpentCents} />
              </div>
            </>
          )}
          {line.bills.map((bill) => (
            <BillRow key={bill.id} bill={bill} readOnly={readOnly} onEdit={() => onEditBill(bill)} />
          ))}
          {!readOnly && !line.hasSubs && (
            // The same supplier usually sends the next bill too.
            <NextBill
              title={line.title}
              vendorHint={line.bills[line.bills.length - 1]?.vendor ?? ""}
              onSave={(amountCents, vendor) => onQuickBill(line.id, amountCents, vendor)}
            />
          )}
        </div>
      ))}

      {trade.otherBills.length > 0 && (
        <div className="border-t border-slate-100 px-4 py-2">
          <div className="text-sm text-slate-800">Not on the estimate</div>
          {trade.otherBills.map((bill) => (
            <BillRow key={bill.id} bill={bill} readOnly={readOnly} onEdit={() => onEditBill(bill)} />
          ))}
        </div>
      )}

      <div className="flex flex-wrap gap-x-4 gap-y-1 px-4 py-2 text-xs font-medium">
        {hidden > 0 && (
          <button onClick={() => setShowAll((v) => !v)} className="text-slate-600">
            {showAll ? "Hide unpriced lines" : `Show ${hidden} unpriced line${hidden > 1 ? "s" : ""}`}
          </button>
        )}
        {!readOnly && (
          <>
            <button onClick={onCost} className="text-indigo-600">
              + Other bill
            </button>
            <button onClick={onPay} className="text-emerald-700">
              Apply payment
            </button>
          </>
        )}
      </div>
    </div>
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
  const lines = trades.find((t) => t.categoryId === categoryId)?.lines ?? [];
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
              {trades.map((t) => (
                <option key={t.categoryId} value={t.categoryId}>
                  {t.name}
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
                  {"↳ ".repeat(l.depth) + l.title}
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
  const lines = phase?.trades.flatMap((t) => {
    const numbers = lineNumbers(t);
    return t.lines.map((l) => ({ ...l, trade: t.name, number: numbers.get(l.id) }));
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
                      {l.number ? `${l.number} ` : ""}
                      {l.title}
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
