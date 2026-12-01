// One change order: what changed, which phase it belongs in, what it costs,
// what the client pays for it and when that is due.

import { useState } from "react";
import { Modal } from "./Modal";
import { centsToInputValue, formatCents, parseMoney } from "../lib/money";
import { phaseLabel } from "../lib/phase";
import { todayLocal } from "../lib/consulting";
import type { ChangeOrder, ProjectPlan } from "../types";

const field = "mt-1 w-full min-w-0 rounded-md border border-slate-300 px-3 py-2 text-base sm:text-sm";
const label = "min-w-0 text-sm font-medium text-slate-700";

export interface ChangeOrderBody {
  date: string;
  phaseId: string;
  description: string;
  costCents: number;
  priceCents: number;
  timing: string;
  duePhaseId: string | null;
}

export function ChangeOrderSheet({
  plan,
  order,
  onSave,
  onDelete,
  onClose,
}: {
  plan: ProjectPlan;
  // Absent when creating one.
  order?: ChangeOrder;
  onSave: (body: ChangeOrderBody) => Promise<void>;
  onDelete?: () => Promise<void>;
  onClose: () => void;
}) {
  const [date, setDate] = useState(order?.date ?? todayLocal());
  const [phaseId, setPhaseId] = useState(order?.phaseId ?? "");
  const [description, setDescription] = useState(order?.description ?? "");
  const [cost, setCost] = useState(order ? centsToInputValue(order.costCents) : "");
  const [price, setPrice] = useState(order ? centsToInputValue(order.priceCents) : "");
  // Until a price is typed, it follows the cost.
  const [priceTyped, setPriceTyped] = useState(Boolean(order));
  const [when, setWhen] = useState(order ? (order.timing === "BEFORE_PHASE" ? `P:${order.duePhaseId}` : order.timing) : "SIGNING");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // The same profit and contingency the rest of the job carries.
  const baseCost = plan.totals.linesCents - plan.totals.changeCostCents;
  const basePrice = plan.totals.priceCents - plan.totals.changePriceCents;
  const suggest = (costCents: number) => Math.round(baseCost > 0 ? (costCents * basePrice) / baseCost : costCents);

  const costCents = cost.trim() === "" ? 0 : parseMoney(cost);
  const shownPrice = priceTyped ? price : costCents ? centsToInputValue(suggest(costCents)) : "";
  const priceCents = shownPrice.trim() === "" ? 0 : parseMoney(shownPrice);
  const margin = costCents !== null && priceCents !== null ? priceCents - costCents : null;

  async function run(action: () => Promise<void>) {
    setSaving(true);
    setError(null);
    try {
      await action();
      onClose();
    } catch (e) {
      setError((e as Error).message);
      setSaving(false);
    }
  }

  return (
    <Modal title={order ? `Change order ${order.code}` : "Create change order"} onClose={onClose}>
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (!description.trim()) return setError("Describe the change.");
          if (!phaseId) return setError("Choose the phase it belongs to.");
          if (costCents === null) return setError("Check your cost.");
          if (!priceCents) return setError("Enter the price to the client.");
          run(() =>
            onSave({
              date,
              phaseId,
              description: description.trim(),
              costCents,
              priceCents,
              timing: when.startsWith("P:") ? "BEFORE_PHASE" : when,
              duePhaseId: when.startsWith("P:") ? when.slice(2) : null,
            }),
          );
        }}
      >
        <label className={label}>
          Description of the change
          <textarea
            autoFocus={!order}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={3}
            className={field}
            placeholder="e.g. Add a skylight over the stairs"
          />
          <span className="mt-1 block text-xs font-normal text-slate-500">The client sees this on the form.</span>
        </label>
        <label className={label}>
          Phase
          <select value={phaseId} onChange={(e) => setPhaseId(e.target.value)} className={field}>
            <option value="">Choose a phase</option>
            {plan.phases.map((p, i) => (
              <option key={p.id} value={p.id}>
                {phaseLabel(i, p.name)}
              </option>
            ))}
          </select>
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className={label}>
            Your cost
            <input inputMode="decimal" value={cost} onChange={(e) => setCost(e.target.value)} className={field} placeholder="0" />
          </label>
          <label className={label}>
            Client price
            <input
              inputMode="decimal"
              value={shownPrice}
              onChange={(e) => {
                setPrice(e.target.value);
                setPriceTyped(true);
              }}
              className={field}
              placeholder="0"
            />
          </label>
        </div>
        <div className={`-mt-1 text-xs ${margin !== null && margin < 0 ? "font-semibold text-rose-700" : "text-slate-500"}`}>
          {!priceTyped
            ? "The price is suggested from this job's profit and contingency. Type over it if you agreed on another."
            : margin === null
              ? ""
              : margin < 0
                ? `${formatCents(-margin)} less than your cost.`
                : `${formatCents(margin)} over your cost.`}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <label className={label}>
            Payment due
            <select value={when} onChange={(e) => setWhen(e.target.value)} className={field}>
              <option value="SIGNING">On signing</option>
              {plan.phases.map((p, i) => (
                <option key={p.id} value={`P:${p.id}`}>
                  Before {phaseLabel(i, p.name)}
                </option>
              ))}
              <option value="END">At end of job</option>
            </select>
          </label>
          <label className={label}>
            Date
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={field} required />
          </label>
        </div>
        {error && <div className="text-sm text-rose-600">{error}</div>}
        <div className="flex items-center justify-between gap-2 pt-1">
          {onDelete ? (
            <button
              type="button"
              disabled={saving}
              onClick={() => {
                if (confirm(`Delete change order ${order?.code}? Its price comes off the job. Any bills entered against it stay.`)) run(onDelete);
              }}
              className="text-xs font-medium text-rose-600"
            >
              Delete
            </button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className="rounded-md border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700">
              Cancel
            </button>
            <button disabled={saving} className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
              {saving ? "Saving…" : "Save"}
            </button>
          </div>
        </div>
      </form>
    </Modal>
  );
}
