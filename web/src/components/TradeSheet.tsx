// A trade's name and its private notes, in one phase.

import { useState } from "react";
import { api } from "../api";
import { Modal } from "./Modal";
import { ownLine } from "../lib/lines";
import type { PlanTrade, ProjectPlan } from "../types";

const field = "mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-base sm:text-sm";

export function TradeSheet({
  base,
  phaseId,
  phaseName,
  trade,
  onSaved,
  onRemove,
  onAddSub,
  onClose,
}: {
  base: string;
  phaseId: string;
  phaseName: string;
  trade: PlanTrade;
  onSaved: (plan: ProjectPlan, renamed: boolean) => void;
  onRemove: () => void;
  onAddSub: () => void;
  onClose: () => void;
}) {
  const [name, setName] = useState(trade.name);
  // Notes left on the trade's own line are edited here too.
  const own = ownLine(trade);
  const [notes, setNotes] = useState([trade.notes, own?.notes].filter(Boolean).join("\n"));
  const [sqft, setSqft] = useState(trade.sqft ? String(trade.sqft) : "");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function save(then?: () => void) {
    setError(null);
    if (!name.trim()) return setError("The category needs a name.");
    const area = sqft.trim() === "" ? null : Math.round(Number(sqft.replace(/,/g, "")));
    if (area !== null && (!Number.isFinite(area) || area < 0)) return setError("Square feet must be a number.");
    setSaving(true);
    try {
      if (own?.notes) await api.put(`${base}/items/${own.id}`, { notes: "" });
      const plan = await api.put<ProjectPlan>(`${base}/phases/${phaseId}/trades/${trade.categoryId}`, { name: name.trim(), notes, sqft: area });
      onSaved(plan, name.trim() !== trade.name);
      onClose();
      then?.();
    } catch (e) {
      setError((e as Error).message);
      setSaving(false);
    }
  }

  return (
    <Modal title={`${trade.name} · ${phaseName}`} onClose={onClose}>
      <div className="flex flex-col gap-3">
        <label className="text-sm font-medium text-slate-700">
          Category name
          <input value={name} onChange={(e) => setName(e.target.value)} className={field} />
        </label>
        <label className="text-sm font-medium text-slate-700">
          Square feet (optional)
          <input inputMode="numeric" value={sqft} onChange={(e) => setSqft(e.target.value)} className={field} placeholder="e.g. 570" />
          <span className="mt-1 block text-xs font-normal text-slate-500">Adds cost per square foot to this job's report.</span>
        </label>
        <label className="text-sm font-medium text-slate-700">
          Notes for the whole category (only you see these)
          <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} className={field} placeholder={"e.g. Brenardes $20,000\nGomes $17,000"} />
        </label>
        <button
          type="button"
          onClick={() => save(onAddSub)}
          className="rounded-md border border-indigo-200 px-4 py-2.5 text-sm font-semibold text-indigo-600"
        >
          + Add sub-line
        </button>
        {error && <div className="text-sm text-rose-600">{error}</div>}
        <div className="flex items-center justify-between gap-2 pt-1">
          <button
            onClick={() => {
              if (trade.totalCents && !confirm(`Remove ${trade.name} from ${phaseName}? Its estimate lines will be deleted.`)) return;
              onRemove();
              onClose();
            }}
            className="text-xs font-medium text-rose-600"
          >
            Remove category
          </button>
          <div className="flex gap-2">
            <button onClick={onClose} className="rounded-md border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700">
              Cancel
            </button>
            <button onClick={() => save()} disabled={saving} className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
              {saving ? "Saving…" : "Save"}
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
