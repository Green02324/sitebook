// One estimate line: its title, type, amount, notes and whether the figure is a
// real contractor quote.

import { useState } from "react";
import { Modal } from "./Modal";
import { centsToInputValue, parseMoney } from "../lib/money";
import type { LineKind, PlanLine } from "../types";

const field = "mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-base sm:text-sm";
const label = "text-sm font-medium text-slate-700";

export interface LineValues {
  title: string;
  kind: LineKind;
  amountCents: number;
  notes: string;
  quoted: boolean;
}

export function LineSheet({
  heading,
  line,
  parentTitle,
  startKind,
  startCents = 0,
  onSave,
  onDelete,
  onAddSub,
  onClose,
}: {
  heading: string;
  // Absent when adding a new line.
  line?: PlanLine;
  // Adding a sub-line: the line it goes under, and what to start it with.
  parentTitle?: string;
  startKind?: LineKind;
  startCents?: number;
  onSave: (values: LineValues) => void;
  onDelete?: () => void;
  // Absent at the deepest level.
  onAddSub?: (values: LineValues) => void;
  onClose: () => void;
}) {
  const [title, setTitle] = useState(line?.title ?? "");
  const [kind, setKind] = useState<LineKind>(line?.kind ?? startKind ?? "MATERIAL");
  const [amount, setAmount] = useState(line?.amountCents ? centsToInputValue(line.amountCents) : !line && startCents ? centsToInputValue(startCents) : "");
  const [notes, setNotes] = useState(line?.notes ?? "");
  const [quoted, setQuoted] = useState(line?.quoted ?? false);
  const [error, setError] = useState<string | null>(null);

  function submit() {
    // A line with sub-lines keeps no figure of its own.
    const amountCents = line?.hasSubs || amount.trim() === "" ? 0 : parseMoney(amount);
    if (!title.trim()) return setError("Give the line a name.");
    if (amountCents === null) return setError("Check the amount.");
    onSave({ title: title.trim(), kind, amountCents, notes, quoted });
    onClose();
  }

  return (
    <Modal title={heading} onClose={onClose}>
      <div className="flex flex-col gap-3">
        {parentTitle && (
          <div className="rounded-md bg-slate-100 px-3 py-2 text-xs text-slate-600">
            Sub-line under <strong>{parentTitle}</strong>.
            {startCents > 0 && " That line's amount moves here; it will show the total of its sub-lines."}
          </div>
        )}
        <label className={label}>
          Line title
          <textarea autoFocus={!line} value={title} onChange={(e) => setTitle(e.target.value)} rows={2} className={field} placeholder="e.g. Framing lumber" />
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className={label}>
            Type
            <select value={kind} onChange={(e) => setKind(e.target.value as LineKind)} className={field}>
              <option value="MATERIAL">Material</option>
              <option value="LABOR">Labor</option>
              <option value="OTHER">Other</option>
            </select>
          </label>
          <label className={label}>
            Amount
            <input
              inputMode="decimal"
              value={line?.hasSubs ? centsToInputValue(line.totalCents) : amount}
              disabled={line?.hasSubs}
              onChange={(e) => setAmount(e.target.value)}
              className={field}
              placeholder="0"
            />
            {line?.hasSubs && <span className="mt-1 block text-xs font-normal text-slate-500">Total of its sub-lines.</span>}
          </label>
        </div>
        <label className="flex items-center gap-3 text-sm text-slate-700">
          <input type="checkbox" className="h-5 w-5 shrink-0" checked={quoted} onChange={(e) => setQuoted(e.target.checked)} />
          Quote In
        </label>
        <label className={label}>
          Notes (only you see these)
          <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} className={field} />
        </label>
        {onAddSub && (
          <button
            type="button"
            onClick={() => {
              // Keep anything just typed here before moving on to the new line.
              const amountCents = line?.hasSubs || amount.trim() === "" ? 0 : parseMoney(amount);
              if (!title.trim() || amountCents === null) return setError("Check the name and amount first.");
              onSave({ title: title.trim(), kind, amountCents, notes, quoted });
              onAddSub({ title: title.trim(), kind, amountCents, notes, quoted });
            }}
            className="rounded-md border border-indigo-200 px-4 py-2.5 text-sm font-semibold text-indigo-600"
          >
            + Add sub-line
          </button>
        )}
        {error && <div className="text-sm text-rose-600">{error}</div>}
        <div className="flex items-center justify-between gap-2 pt-1">
          {onDelete ? (
            <button
              onClick={() => {
                if ((line?.amountCents || line?.hasSubs) && !confirm(line?.hasSubs ? "Delete this line and all its sub-lines?" : "Delete this line?")) return;
                onDelete();
                onClose();
              }}
              className="text-xs font-medium text-rose-600"
            >
              Delete line
            </button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <button onClick={onClose} className="rounded-md border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700">
              Cancel
            </button>
            <button onClick={submit} className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white">
              Save
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
