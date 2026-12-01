// Edit the whole payment schedule at once, in dollars or percentages.
// By percentage it can't be saved until the shares add up to 100%.

import { useState } from "react";
import { Modal } from "./Modal";
import { centsToInputValue, formatCents, parseMoney } from "../lib/money";
import { phaseLabel } from "../lib/phase";
import type { PlanMilestone, PlanPhase, ProjectPlan } from "../types";

const field = "w-full rounded-md border border-slate-300 px-3 py-2 text-base sm:text-sm";

export interface ScheduleBody {
  mode: "AMOUNT" | "PERCENT";
  milestones: { label: string; timing: string; phaseId: string | null; amountCents: number | null; percentBps: number | null }[];
}

interface Row {
  label: string;
  when: string;
  // Percent or dollars, whichever the mode is. Blank dollars = suggested.
  value: string;
  suggestedCents: number;
}

const whenOf = (m: PlanMilestone) => (m.timing === "BEFORE_PHASE" ? `P:${m.phaseId}` : m.timing);

export function ScheduleEditor({
  plan,
  phases,
  onSave,
  onClose,
}: {
  plan: ProjectPlan;
  phases: PlanPhase[];
  onSave: (body: ScheduleBody) => void;
  onClose: () => void;
}) {
  const price = plan.totals.priceCents;
  const [mode, setMode] = useState(plan.drawMode);
  const [rows, setRows] = useState<Row[]>(
    plan.milestones.map((m) => ({
      label: m.label,
      when: whenOf(m),
      value:
        plan.drawMode === "PERCENT" ? String((m.percentBps ?? 0) / 100) : m.amountCents != null ? centsToInputValue(m.amountCents) : "",
      suggestedCents: m.suggestedCents,
    })),
  );
  const [error, setError] = useState<string | null>(null);

  const setRow = (index: number, patch: Partial<Row>) => setRows((list) => list.map((r, i) => (i === index ? { ...r, ...patch } : r)));
  const bps = (value: string) => Math.round((Number(value) || 0) * 100);
  const cents = (r: Row) => (r.value.trim() === "" ? r.suggestedCents : (parseMoney(r.value) ?? 0));
  const totalBps = rows.reduce((s, r) => s + bps(r.value), 0);
  const totalCents = rows.reduce((s, r) => s + cents(r), 0);
  const percentOk = mode !== "PERCENT" || rows.length === 0 || totalBps === 10000;

  // Switching keeps roughly the same money in each payment.
  function switchMode(next: "AMOUNT" | "PERCENT") {
    if (next === mode) return;
    if (next === "PERCENT") {
      let used = 0;
      setRows((list) =>
        list.map((r, i) => {
          const share = price === 0 ? 0 : i === list.length - 1 ? 10000 - used : Math.round((cents(r) / price) * 10000);
          used += share;
          return { ...r, value: price === 0 ? "" : String(Math.max(0, share) / 100) };
        }),
      );
    } else {
      setRows((list) => list.map((r) => ({ ...r, value: price === 0 ? "" : centsToInputValue(Math.round((price * bps(r.value)) / 10000)) })));
    }
    setMode(next);
  }

  function submit() {
    setError(null);
    if (rows.some((r) => !r.label.trim())) return setError("Every payment needs a name.");
    if (mode === "AMOUNT" && rows.some((r) => r.value.trim() !== "" && parseMoney(r.value) === null)) return setError("Check the amounts.");
    if (!percentOk) return setError("Percentages must add up to 100%.");
    onSave({
      mode,
      milestones: rows.map((r) => ({
        label: r.label.trim(),
        timing: r.when.startsWith("P:") ? "BEFORE_PHASE" : r.when,
        phaseId: r.when.startsWith("P:") ? r.when.slice(2) : null,
        amountCents: mode === "AMOUNT" && r.value.trim() !== "" ? parseMoney(r.value) : null,
        percentBps: mode === "PERCENT" ? bps(r.value) : null,
      })),
    });
    onClose();
  }

  return (
    <Modal title="Payment schedule" onClose={onClose}>
      <div className="flex flex-col gap-3">
        <div className="flex rounded-md bg-slate-100 p-0.5" role="group" aria-label="Set payments by">
          {(["AMOUNT", "PERCENT"] as const).map((m) => (
            <button
              key={m}
              onClick={() => switchMode(m)}
              aria-pressed={mode === m}
              className={`flex-1 rounded px-3 py-2 text-sm font-medium ${mode === m ? "bg-indigo-600 text-white" : "text-slate-600"}`}
            >
              {m === "AMOUNT" ? "Dollars" : "Percent"}
            </button>
          ))}
        </div>

        {rows.map((r, i) => (
          <div key={i} className="flex flex-col gap-2 rounded-md border border-slate-200 p-2">
            <div className="flex gap-2">
              <div className="min-w-0 flex-1">
                <input value={r.label} onChange={(e) => setRow(i, { label: e.target.value })} className={field} aria-label="Payment name" />
              </div>
              <div className="w-28 shrink-0">
                <input
                  inputMode="decimal"
                  value={r.value}
                  onChange={(e) => setRow(i, { value: e.target.value })}
                  className={`${field} text-right`}
                  placeholder={mode === "PERCENT" ? "%" : formatCents(r.suggestedCents)}
                  aria-label={mode === "PERCENT" ? "Percent" : "Amount"}
                />
              </div>
            </div>
            <div className="flex items-center gap-2">
              <select value={r.when} onChange={(e) => setRow(i, { when: e.target.value })} className={field} aria-label="When it is due">
                <option value="SIGNING">Due on signing</option>
                {phases.map((p, n) => (
                  <option key={p.id} value={`P:${p.id}`}>
                    Due before {phaseLabel(n, p.name)}
                  </option>
                ))}
                <option value="END">Due at end of job</option>
              </select>
              <button onClick={() => setRows((l) => l.filter((_, j) => j !== i))} className="px-2 text-rose-600" aria-label="Remove payment">
                ✕
              </button>
            </div>
            {mode === "PERCENT" && <div className="text-xs text-slate-500">{formatCents(Math.round((price * bps(r.value)) / 10000))}</div>}
          </div>
        ))}
        <button
          onClick={() => setRows((l) => [...l, { label: `Payment ${l.length + 1}`, when: "END", value: "", suggestedCents: 0 }])}
          className="self-start text-sm font-medium text-indigo-600"
        >
          + Add a payment
        </button>

        {mode === "PERCENT" ? (
          <div className={`rounded-md px-3 py-2 text-sm font-medium ${percentOk ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-800"}`}>
            Total {totalBps / 100}%
            {!percentOk && ` — ${Math.abs(10000 - totalBps) / 100}% ${totalBps < 10000 ? "left to assign" : "too much"}`}
          </div>
        ) : (
          <div className={`rounded-md px-3 py-2 text-sm ${totalCents === price ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-800"}`}>
            Total {formatCents(totalCents)} of {formatCents(price)}
            <span className="block text-xs">Leave an amount blank to use the suggested figure.</span>
          </div>
        )}
        {error && <div className="text-sm text-rose-600">{error}</div>}
        <div className="flex justify-end gap-2">
          <button onClick={onClose} className="rounded-md border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700">
            Cancel
          </button>
          <button onClick={submit} disabled={!percentOk} className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
            Save
          </button>
        </div>
      </div>
    </Modal>
  );
}
