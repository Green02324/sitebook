// Everything about one trade in one phase: its name, private notes (competing
// quotes and the like) and any named line items. Nothing is saved until Save.

import { useState } from "react";
import { api } from "../api";
import { Modal } from "./Modal";
import { centsToInputValue, parseMoney } from "../lib/money";
import type { PlanTrade, ProjectPlan } from "../types";

const field = "w-full rounded-md border border-slate-300 px-3 py-2 text-base sm:text-sm";

interface Row {
  id?: string;
  description: string;
  amount: string;
}

export function TradeSheet({
  base,
  phaseId,
  phaseName,
  trade,
  onSaved,
  onRemove,
  onClose,
}: {
  base: string;
  phaseId: string;
  phaseName: string;
  trade: PlanTrade;
  onSaved: (plan: ProjectPlan, renamed: boolean) => void;
  onRemove: () => void;
  onClose: () => void;
}) {
  const [name, setName] = useState(trade.name);
  const [notes, setNotes] = useState(trade.notes ?? "");
  const [rows, setRows] = useState<Row[]>(
    trade.items.map((i) => ({ id: i.id, description: i.description ?? "", amount: centsToInputValue(i.amountCents) })),
  );
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const setRow = (index: number, patch: Partial<Row>) => setRows((list) => list.map((r, i) => (i === index ? { ...r, ...patch } : r)));

  async function save() {
    setError(null);
    if (!name.trim()) return setError("The trade needs a name.");
    const filled = rows.filter((r) => r.id || r.description.trim() || r.amount.trim());
    if (filled.some((r) => !r.description.trim() || parseMoney(r.amount) === null)) return setError("Each line needs a name and an amount.");

    setSaving(true);
    const tradeUrl = `${base}/phases/${phaseId}/trades/${trade.categoryId}`;
    try {
      // Lines first: renaming can move the trade to a new id.
      for (const old of trade.items) {
        if (!filled.some((r) => r.id === old.id)) await api.delete(`${base}/items/${old.id}`);
      }
      for (const row of filled) {
        const body = { description: row.description.trim(), amountCents: parseMoney(row.amount)! };
        const old = trade.items.find((i) => i.id === row.id);
        if (!row.id) await api.post(`${tradeUrl}/items`, body);
        else if (old && (old.description !== body.description || old.amountCents !== body.amountCents)) await api.put(`${base}/items/${row.id}`, body);
      }
      const plan = await api.put<ProjectPlan>(tradeUrl, { name: name.trim(), notes });
      onSaved(plan, name.trim() !== trade.name);
      onClose();
    } catch (e) {
      setError((e as Error).message);
      setSaving(false);
    }
  }

  return (
    <Modal title={`${trade.name} · ${phaseName}`} onClose={onClose}>
      <div className="flex flex-col gap-3">
        <label className="text-sm font-medium text-slate-700">
          Trade name
          <input value={name} onChange={(e) => setName(e.target.value)} className={`${field} mt-1`} />
        </label>
        <label className="text-sm font-medium text-slate-700">
          Notes (only you see these)
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={3}
            className={`${field} mt-1`}
            placeholder={"e.g. Brenardes $20,000\nGomes $17,000"}
          />
        </label>
        <div>
          <div className="text-sm font-medium text-slate-700">Line items</div>
          {rows.map((row, i) => (
            <div key={row.id ?? `new-${i}`} className="mt-1 flex items-center gap-2">
              <div className="min-w-0 flex-1">
                <input value={row.description} onChange={(e) => setRow(i, { description: e.target.value })} className={field} placeholder="Name" aria-label="Line name" />
              </div>
              <div className="w-28 shrink-0">
                <input
                  inputMode="decimal"
                  value={row.amount}
                  onChange={(e) => setRow(i, { amount: e.target.value })}
                  className={`${field} text-right`}
                  placeholder="0"
                  aria-label="Line amount"
                />
              </div>
              <button onClick={() => setRows((l) => l.filter((_, j) => j !== i))} className="px-1 text-rose-600" aria-label="Delete line">
                ✕
              </button>
            </div>
          ))}
          <button onClick={() => setRows((l) => [...l, { description: "", amount: "" }])} className="mt-2 text-sm font-medium text-indigo-600">
            + Add a line item
          </button>
        </div>
        {error && <div className="text-sm text-rose-600">{error}</div>}
        <div className="flex items-center justify-between gap-2 pt-1">
          <button
            onClick={() => {
              if (trade.totalCents && !confirm(`Remove ${trade.name} from ${phaseName}? Its estimate figures will be deleted.`)) return;
              onRemove();
              onClose();
            }}
            className="text-xs font-medium text-rose-600"
          >
            Remove trade
          </button>
          <div className="flex gap-2">
            <button onClick={onClose} className="rounded-md border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700">
              Cancel
            </button>
            <button onClick={save} disabled={saving} className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
              {saving ? "Saving…" : "Save"}
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
