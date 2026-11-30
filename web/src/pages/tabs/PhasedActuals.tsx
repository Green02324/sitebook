// Money actually spent and received on a phased job, with a live balance and
// profit or loss for each phase.

import { useEffect, useState } from "react";
import { useOutletContext } from "react-router-dom";
import { api } from "../../api";
import { useView, withViewParams } from "../../context/ViewContext";
import { Modal } from "../../components/Modal";
import { centsToInputValue, formatCents, parseMoney } from "../../lib/money";
import { formatDay, todayLocal } from "../../lib/consulting";
import type { ProjectDetailContext } from "../ProjectDetail";
import type { Job, JobCost, JobPayment, JobPhase } from "../../types";

const card = "rounded-lg border border-slate-200 bg-white";
const field = "mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-base sm:text-sm";
const label = "text-sm font-medium text-slate-700";

const signed = (cents: number) => (cents < 0 ? `-${formatCents(-cents)}` : formatCents(cents));
const tone = (cents: number) => (cents < 0 ? "text-rose-700" : "text-emerald-700");

// What a new entry starts with when opened from a phase or trade.
interface Preset {
  phaseId?: string;
  categoryId?: string;
}

export function PhasedActuals() {
  const { project, readOnly } = useOutletContext<ProjectDetailContext>();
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
  }, [project.id, view.targetUserId, view.readOnly]);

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
          <Figure name="Received" value={formatCents(t.receivedCents)} tone="text-emerald-700" />
          <Figure name="Still owed" value={formatCents(t.owedCents)} tone="text-amber-700" />
          <Figure name="Costs paid" value={formatCents(t.costCents)} tone="text-rose-700" />
          <Figure name="Cash position" value={signed(t.cashCents)} tone={tone(t.cashCents)} />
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
                  {isOpen ? "▾" : "▸"} {index + 1}. {phase.name}
                </span>
                <span className={`shrink-0 text-right text-sm font-semibold ${tone(phase.cashCents)}`}>
                  {signed(phase.cashCents)}
                  <span className="block text-xs font-normal text-slate-500">cash</span>
                </span>
              </span>
              <span className="mt-2 block h-1.5 overflow-hidden rounded-full bg-slate-200">
                <span className="block h-full bg-emerald-400" style={{ width: `${paidShare}%` }} />
              </span>
              <span className="mt-1 flex justify-between text-xs text-slate-500">
                <span>
                  Paid {formatCents(phase.paidCents)} of {formatCents(phase.priceCents)}
                </span>
                <span>Costs {formatCents(phase.costCents)}</span>
              </span>
            </button>

            {isOpen && (
              <PhaseDetail
                phase={phase}
                readOnly={readOnly}
                onCost={(categoryId) => setCost({ preset: { phaseId: phase.id, categoryId } })}
                onPay={(categoryId) => setPayment({ preset: { phaseId: phase.id, categoryId } })}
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
            {c.note && <div className="whitespace-pre-line text-xs text-slate-500">{c.note}</div>}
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
}: {
  phase: JobPhase;
  readOnly: boolean;
  onCost: (categoryId?: string) => void;
  onPay: (categoryId?: string) => void;
}) {
  const [picked, setPicked] = useState<string | null>(null);
  const columns = "grid grid-cols-[minmax(0,1fr)_4.75rem_4.75rem_4.75rem] gap-2 px-4 sm:grid-cols-[minmax(0,1fr)_8rem_8rem_8rem]";
  // Rounded to whole dollars here so three figures fit across a phone.
  const short = (cents: number) => (cents ? `$${Math.round(cents / 100).toLocaleString("en-US")}` : "—");

  return (
    <div className="border-t border-slate-100 pb-3">
      <div className={`${columns} py-1.5 text-xs font-medium text-slate-500`}>
        <span>Trade</span>
        <span className="text-right">Est. cost</span>
        <span className="text-right">Spent</span>
        <span className="text-right">Paid in</span>
      </div>
      {phase.trades.map((trade) => (
        <div key={trade.categoryId} className="border-t border-slate-100 py-1.5">
          <button
            disabled={readOnly}
            onClick={() => setPicked(picked === trade.categoryId ? null : trade.categoryId)}
            className={`${columns} w-full text-left text-sm`}
          >
            <span className="text-slate-800">{trade.name}</span>
            <span className="text-right text-slate-500">{short(trade.estimateCents)}</span>
            <span className={`text-right ${trade.costCents > trade.estimateCents ? "font-semibold text-rose-700" : "text-slate-700"}`}>{short(trade.costCents)}</span>
            <span className="text-right text-emerald-700">{short(trade.paidCents)}</span>
          </button>
          {picked === trade.categoryId && (
            <div className="flex justify-end gap-2 px-4 pt-1.5">
              <button onClick={() => onCost(trade.categoryId)} className="rounded-md border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700">
                Add cost
              </button>
              <button onClick={() => onPay(trade.categoryId)} className="rounded-md border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700">
                Apply payment
              </button>
            </div>
          )}
        </div>
      ))}
      <div className="flex flex-col gap-1 border-t border-slate-100 px-4 pt-2 text-xs text-slate-600">
        <div className="flex justify-between">
          <span>Client owes on this phase</span>
          <span>{formatCents(phase.owedCents)}</span>
        </div>
        <div className="flex justify-between">
          <span>Cash (paid in less costs)</span>
          <span className={tone(phase.cashCents)}>{signed(phase.cashCents)}</span>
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
  const trades = job.phases.find((p) => p.id === phaseId)?.trades ?? [];

  return (
    <Modal title={entry ? "Edit cost" : "Add cost"} onClose={onClose}>
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          form.submit((amountCents) =>
            onSubmit({ date: form.date, amountCents, phaseId: phaseId || null, categoryId: categoryId || null, kind, vendor, note }),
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
              setCategoryId("");
            }}
            className={field}
          >
            <option value="">Not assigned</option>
            {job.phases.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className={label}>
            Trade
            <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)} className={field} disabled={!phaseId}>
              <option value="">—</option>
              {trades.map((t) => (
                <option key={t.categoryId} value={t.categoryId}>
                  {t.name}
                </option>
              ))}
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
  const [categoryId, setCategoryId] = useState(entry?.categoryId ?? preset?.categoryId ?? "");
  const [part, setPart] = useState(entry?.part ?? "");
  const [note, setNote] = useState(entry?.note ?? "");
  const trades = job.phases.find((p) => p.id === phaseId)?.trades ?? [];
  const trade = trades.find((t) => t.categoryId === categoryId);

  return (
    <Modal title={entry ? "Edit payment" : "Record payment"} onClose={onClose}>
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          form.submit((amountCents) =>
            onSubmit({ date: form.date, amountCents, phaseId: phaseId || null, categoryId: categoryId || null, part: part || null, note }),
          );
        }}
      >
        {form.fields}
        <label className={label}>
          Apply to
          <select
            value={phaseId}
            onChange={(e) => {
              setPhaseId(e.target.value);
              setCategoryId("");
              setPart("");
            }}
            className={field}
          >
            <option value="">Automatic (oldest unpaid first)</option>
            {job.phases.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} — owes {formatCents(p.owedCents)}
              </option>
            ))}
          </select>
        </label>
        {phaseId && (
          <label className={label}>
            Trade
            <select
              value={categoryId}
              onChange={(e) => {
                setCategoryId(e.target.value);
                setPart("");
              }}
              className={field}
            >
              <option value="">Whole phase</option>
              {trades.map((t) => (
                <option key={t.categoryId} value={t.categoryId}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {trade && (
          <label className={label}>
            Part
            <select value={part} onChange={(e) => setPart(e.target.value)} className={field}>
              <option value="">Whole trade</option>
              <option value="LABOR">Labor</option>
              <option value="MATERIAL">Material</option>
              {trade.items.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.description}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className={label}>
          Note
          <input value={note} onChange={(e) => setNote(e.target.value)} className={field} placeholder="e.g. Check #1042" />
        </label>
        <div className="text-xs text-slate-500">
          {phaseId ? "Anything extra spills into the rest of that phase, then the next." : "Fills the earliest unpaid work first."}
        </div>
        {form.error && <div className="text-sm text-rose-600">{form.error}</div>}
        <Buttons saving={form.saving} onClose={onClose} />
      </form>
    </Modal>
  );
}
