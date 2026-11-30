// The estimate for a job set up through the walkthrough: phase by phase, trade
// by trade, labor and material, with profit and contingency on each phase.
// Figures save as you leave each box, and every save returns the whole plan.

import { useEffect, useState } from "react";
import { useOutletContext } from "react-router-dom";
import { api, fetchBlob } from "../../api";
import { useView, withViewParams } from "../../context/ViewContext";
import { Modal } from "../../components/Modal";
import { TradeAdder } from "../../components/TradeAdder";
import { centsToInputValue, formatCents } from "../../lib/money";
import type { ProjectDetailContext } from "../ProjectDetail";
import type { PlanMilestone, PlanPhase, PlanTrade, ProjectPlan, TemplatesResponse } from "../../types";

const card = "rounded-lg border border-slate-200 bg-white";
const field = "w-full rounded-md border border-slate-300 px-3 py-2 text-base sm:py-1.5 sm:text-sm";
const smallBtn = "rounded-md border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50";

function parseAmount(text: string): number | null {
  const clean = text.replace(/[$,\s]/g, "");
  if (clean === "") return 0;
  const n = Number(clean);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : null;
}

// 30000 reads as "30,000" until you tap into it.
function showAmount(cents: number): string {
  if (!cents) return "";
  return (cents / 100).toLocaleString("en-US", { minimumFractionDigits: cents % 100 ? 2 : 0, maximumFractionDigits: 2 });
}

// A money box that saves when you leave it, and only if the figure changed.
// Enter jumps to the next box, so a column of prices can be keyed straight in.
function MoneyInput({ cents, label, onSave }: { cents: number; label: string; onSave: (cents: number) => void }) {
  const shown = showAmount(cents);
  const [text, setText] = useState(shown);
  useEffect(() => setText(shown), [shown]);

  function commit() {
    const next = parseAmount(text);
    if (next === null) return setText(shown);
    if (next !== cents) onSave(next);
  }

  return (
    <input
      inputMode="decimal"
      enterKeyHint="next"
      data-money=""
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key !== "Enter") return;
        const boxes = [...document.querySelectorAll<HTMLInputElement>("input[data-money]")];
        const next = boxes[boxes.indexOf(e.currentTarget) + 1];
        if (next) next.focus();
        else e.currentTarget.blur();
      }}
      onFocus={(e) => e.currentTarget.select()}
      placeholder="0"
      aria-label={label}
      className="w-full min-w-0 rounded-md border border-slate-300 px-2 py-2 text-right text-base sm:py-1.5 sm:text-sm"
    />
  );
}

interface TemplateChange {
  op: "addTrade" | "removeTrade" | "addPhase" | "removePhase";
  phaseName: string;
  trade?: string;
}

export function PhasedEstimate() {
  const { project, readOnly, reloadCategories } = useOutletContext<ProjectDetailContext>();
  const view = useView();
  const base = `/projects/${project.id}/plan`;
  const [plan, setPlan] = useState<ProjectPlan | null>(null);
  const [library, setLibrary] = useState<string[]>([]);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  // Which trade row and which phase have their extra controls showing.
  const [menu, setMenu] = useState<string | null>(null);
  const [editingPhase, setEditingPhase] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<TemplateChange | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [newPhase, setNewPhase] = useState("");
  const [itemFor, setItemFor] = useState<{ phase: PlanPhase; trade: PlanTrade; item?: PlanTrade["items"][number] } | null>(null);
  const [milestone, setMilestone] = useState<PlanMilestone | "new" | null>(null);

  useEffect(() => {
    api
      .get<ProjectPlan>(withViewParams(base, view))
      .then(setPlan)
      .catch((e) => setError((e as Error).message));
    if (!readOnly) api.get<TemplatesResponse>("/templates").then((t) => setLibrary(t.trades)).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.id, view.targetUserId, view.readOnly]);

  async function save(request: () => Promise<ProjectPlan>, change?: TemplateChange) {
    setError(null);
    setNote(null);
    try {
      setPlan(await request());
      if (change) {
        reloadCategories();
        if (project.typeNames.length > 0) setPending(change);
      }
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function saveToTemplate(typeName: string) {
    if (!pending) return;
    try {
      await api.patch("/templates/by-name", { typeName, ...pending });
      setNote(`Saved to the ${typeName} template.`);
    } catch (e) {
      setError((e as Error).message);
    }
    setPending(null);
  }

  async function openClientPdf() {
    const tab = window.open("", "_blank");
    try {
      const url = URL.createObjectURL(await fetchBlob(withViewParams(`${base}/client-pdf`, view)));
      if (tab) tab.location.href = url;
      else window.location.href = url;
    } catch (e) {
      tab?.close();
      setError((e as Error).message);
    }
  }

  async function openInternalPdf() {
    const tab = window.open("", "_blank");
    try {
      const url = URL.createObjectURL(await fetchBlob(withViewParams(`/projects/${project.id}/estimate/pdf`, view)));
      if (tab) tab.location.href = url;
      else window.location.href = url;
    } catch (e) {
      tab?.close();
      setError((e as Error).message);
    }
  }

  if (!plan) return <div className="text-sm text-slate-500">{error ?? "Loading…"}</div>;

  const { totals } = plan;
  const scheduled = plan.milestones.reduce((s, m) => s + (m.amountCents ?? m.suggestedCents), 0);
  const gap = totals.priceCents - scheduled;
  const dueAt = (m: PlanMilestone) =>
    m.timing === "SIGNING" ? -1 : m.timing === "END" ? plan.phases.length : plan.phases.findIndex((p) => p.id === m.phaseId);
  const payments = [...plan.milestones].sort((a, b) => dueAt(a) - dueAt(b));

  const columns = "grid grid-cols-[minmax(0,1fr)_5.5rem_5.5rem_1.75rem] items-center gap-2 px-3 sm:grid-cols-[minmax(0,1fr)_9rem_9rem_2rem] sm:px-4";

  return (
    <div className="flex flex-col gap-3">
      {/* The number that matters stays on screen while pricing. */}
      <div className="sticky top-0 z-10 -mx-1 flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-4 py-3">
        <div>
          <div className="text-xs text-slate-500">Client price</div>
          <div className="text-xl font-bold text-slate-900">{formatCents(totals.priceCents)}</div>
        </div>
        <button onClick={openClientPdf} className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white">
          Client estimate
        </button>
      </div>

      <div className={`${card} p-4`}>
        <div className="grid grid-cols-2 gap-3">
          <PercentInput
            bps={plan.profitBps}
            label="Profit"
            disabled={readOnly}
            onSave={(profitBps) => save(() => api.put<ProjectPlan>(`${base}/settings`, { profitBps }))}
          />
          <PercentInput
            bps={plan.contingencyBps}
            label="Contingency"
            disabled={readOnly}
            onSave={(contingencyBps) => save(() => api.put<ProjectPlan>(`${base}/settings`, { contingencyBps }))}
          />
        </div>
        <div className="mt-2 text-xs text-slate-500">
          Cost {formatCents(totals.linesCents)} + profit {formatCents(totals.profitCents)} + contingency {formatCents(totals.contingencyCents)}
        </div>
        <button onClick={openInternalPdf} className="mt-2 text-xs font-medium text-indigo-600">
          Print internal copy with all prices
        </button>
      </div>

      {error && <div className="rounded-md bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</div>}

      {plan.phases.map((phase, index) => {
        const isOpen = open[phase.id] ?? index === 0;
        const tools = editingPhase === phase.id;
        return (
          <div key={phase.id} className={card}>
            <button
              onClick={() => setOpen((o) => ({ ...o, [phase.id]: !isOpen }))}
              className="flex w-full items-center justify-between gap-3 px-3 py-3 text-left sm:px-4"
              aria-expanded={isOpen}
            >
              <span className="font-semibold text-slate-900">
                {isOpen ? "▾" : "▸"} {index + 1}. {phase.name}
              </span>
              <span className="text-sm font-semibold text-slate-900">{formatCents(phase.priceCents)}</span>
            </button>

            {isOpen && (
              <div className="border-t border-slate-100 pb-3">
                {phase.trades.length > 0 && (
                  <div className={`${columns} py-1.5 text-xs font-medium text-slate-500`}>
                    <span>Trade</span>
                    <span className="text-right">Labor</span>
                    <span className="text-right">Material</span>
                    <span />
                  </div>
                )}
                {phase.trades.map((trade) => {
                  const key = `${phase.id}:${trade.categoryId}`;
                  const amount = (kind: "LABOR" | "MATERIAL", amountCents: number) =>
                    save(() => api.put<ProjectPlan>(`${base}/phases/${phase.id}/trades/${trade.categoryId}/amount`, { kind, amountCents }));
                  return (
                    <div key={trade.categoryId} className="border-t border-slate-100 py-1.5">
                      <div className={columns}>
                        <span className="text-sm leading-tight text-slate-800">
                          {trade.name}
                          {trade.items.length > 0 && <span className="block text-xs text-slate-500">{formatCents(trade.totalCents)}</span>}
                        </span>
                        {readOnly ? (
                          <>
                            <span className="text-right text-sm text-slate-700">{formatCents(trade.laborCents)}</span>
                            <span className="text-right text-sm text-slate-700">{formatCents(trade.materialCents)}</span>
                            <span />
                          </>
                        ) : (
                          <>
                            <MoneyInput cents={trade.laborCents} label={`${trade.name} labor`} onSave={(c) => amount("LABOR", c)} />
                            <MoneyInput cents={trade.materialCents} label={`${trade.name} material`} onSave={(c) => amount("MATERIAL", c)} />
                            <button
                              onClick={() => setMenu(menu === key ? null : key)}
                              className="h-8 rounded text-lg leading-none text-slate-500"
                              aria-label={`More for ${trade.name}`}
                              aria-expanded={menu === key}
                            >
                              ⋯
                            </button>
                          </>
                        )}
                      </div>
                      {trade.items.map((item) => (
                        <div key={item.id} className="flex items-center justify-between gap-2 px-6 py-1 text-xs text-slate-600">
                          <button
                            disabled={readOnly}
                            onClick={() => setItemFor({ phase, trade, item })}
                            className="min-w-0 truncate py-1 text-left underline decoration-slate-300 underline-offset-2 disabled:no-underline"
                          >
                            ↳ {item.description}
                          </button>
                          <span className="flex items-center gap-3">
                            {formatCents(item.amountCents)}
                            {!readOnly && (
                              <button
                                onClick={() => save(() => api.delete<ProjectPlan>(`${base}/items/${item.id}`))}
                                className="text-rose-600"
                                aria-label={`Delete ${item.description}`}
                              >
                                ✕
                              </button>
                            )}
                          </span>
                        </div>
                      ))}
                      {menu === key && (
                        <div className="flex justify-end gap-2 px-3 pt-1.5 sm:px-4">
                          <button
                            onClick={() => {
                              setMenu(null);
                              setItemFor({ phase, trade });
                            }}
                            className={smallBtn}
                          >
                            Add other item
                          </button>
                          <button
                            onClick={() => {
                              if (trade.totalCents && !confirm(`Remove ${trade.name} from ${phase.name}? Its ${formatCents(trade.totalCents)} estimate will be deleted.`)) return;
                              setMenu(null);
                              save(() => api.delete<ProjectPlan>(`${base}/phases/${phase.id}/trades/${trade.categoryId}`), {
                                op: "removeTrade",
                                phaseName: phase.name,
                                trade: trade.name,
                              });
                            }}
                            className={`${smallBtn} text-rose-600`}
                          >
                            Remove trade
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}

                <div className="border-t border-slate-100 px-3 pt-2 text-xs text-slate-500 sm:px-4">
                  Cost {formatCents(phase.linesCents)} · Profit {formatCents(phase.profitCents)} · Contingency {formatCents(phase.contingencyCents)}
                </div>

                {!readOnly && (
                  <div className="flex flex-col gap-2 px-3 pt-2 sm:px-4">
                    <div className="flex gap-2">
                      <div className="min-w-0 flex-1">
                        <TradeAdder
                          library={library}
                          existing={phase.trades.map((t) => t.name)}
                          onAdd={(name) =>
                            save(() => api.post<ProjectPlan>(`${base}/phases/${phase.id}/trades`, { name }), {
                              op: "addTrade",
                              phaseName: phase.name,
                              trade: name,
                            })
                          }
                        />
                      </div>
                      <button className={smallBtn} onClick={() => setEditingPhase(tools ? null : phase.id)} aria-expanded={tools}>
                        Edit phase
                      </button>
                    </div>
                    {tools && (
                      <div className="flex flex-wrap gap-2">
                        <button className={smallBtn} disabled={index === 0} onClick={() => save(() => api.put<ProjectPlan>(`${base}/phases/${phase.id}`, { move: "up" }))}>
                          Move up
                        </button>
                        <button
                          className={smallBtn}
                          disabled={index === plan.phases.length - 1}
                          onClick={() => save(() => api.put<ProjectPlan>(`${base}/phases/${phase.id}`, { move: "down" }))}
                        >
                          Move down
                        </button>
                        <button
                          className={smallBtn}
                          onClick={() => {
                            const name = prompt("Rename phase", phase.name)?.trim();
                            if (name && name !== phase.name) save(() => api.put<ProjectPlan>(`${base}/phases/${phase.id}`, { name }));
                          }}
                        >
                          Rename
                        </button>
                        <button
                          className={`${smallBtn} text-rose-600`}
                          onClick={() => {
                            if (!confirm(`Remove the ${phase.name} phase and its estimate figures?`)) return;
                            save(() => api.delete<ProjectPlan>(`${base}/phases/${phase.id}`), { op: "removePhase", phaseName: phase.name });
                          }}
                        >
                          Remove phase
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })}

      {!readOnly && (
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            const name = newPhase.trim();
            if (!name) return;
            setNewPhase("");
            save(() => api.post<ProjectPlan>(`${base}/phases`, { name }), { op: "addPhase", phaseName: name });
          }}
        >
          <input value={newPhase} onChange={(e) => setNewPhase(e.target.value)} className={field} placeholder="Add a phase" />
          <button className="rounded-md border border-slate-300 px-4 text-sm font-medium text-slate-700">Add</button>
        </form>
      )}

      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold text-slate-900">Payment schedule</h2>
        {!readOnly && (
          <button onClick={() => setMilestone("new")} className={smallBtn}>
            Add payment
          </button>
        )}
      </div>
      <div className={`${card} divide-y divide-slate-100`}>
        {payments.map((m) => (
          <button
            key={m.id}
            disabled={readOnly}
            onClick={() => setMilestone(m)}
            className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-slate-50"
          >
            <span className="min-w-0">
              <span className="block text-sm font-medium text-slate-800">{m.label}</span>
              <span className="block text-xs text-slate-500">
                {m.timing === "SIGNING"
                  ? "Due on signing"
                  : m.timing === "END"
                    ? "Due at end of job"
                    : `Due before ${plan.phases.find((p) => p.id === m.phaseId)?.name ?? "a removed phase"}`}
              </span>
            </span>
            <span className="flex items-center gap-3">
              <span className="text-right">
                <span className="block text-sm font-semibold text-slate-900">{formatCents(m.amountCents ?? m.suggestedCents)}</span>
                <span className="block text-xs text-slate-500">{m.amountCents === null ? "suggested" : "your amount"}</span>
              </span>
              {!readOnly && <span className="text-slate-400">›</span>}
            </span>
          </button>
        ))}
        {plan.milestones.length === 0 && <div className="px-4 py-4 text-sm text-slate-500">No payments scheduled.</div>}
      </div>
      {plan.milestones.length > 0 && gap !== 0 && (
        <div className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-800">
          Payments total {formatCents(scheduled)}, which is {formatCents(Math.abs(gap))} {gap > 0 ? "short of" : "more than"} the client price.
        </div>
      )}

      {(pending || note) && (
        <div className="sticky bottom-2 z-20 rounded-lg border border-indigo-200 bg-white p-3" role="status">
          {pending ? (
            <>
              <div className="text-sm text-slate-700">
                {pending.op === "addTrade" && `Added ${pending.trade}.`}
                {pending.op === "removeTrade" && `Removed ${pending.trade}.`}
                {pending.op === "addPhase" && `Added the ${pending.phaseName} phase.`}
                {pending.op === "removePhase" && `Removed the ${pending.phaseName} phase.`} Change the template too?
              </div>
              <div className="mt-2 flex flex-wrap gap-2">
                {project.typeNames.map((t) => (
                  <button key={t} onClick={() => saveToTemplate(t)} className="rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white">
                    {t}
                  </button>
                ))}
                <button onClick={() => setPending(null)} className={smallBtn}>
                  Just this job
                </button>
              </div>
            </>
          ) : (
            <div className="flex items-center justify-between gap-3 text-sm text-emerald-700">
              {note}
              <button onClick={() => setNote(null)} aria-label="Dismiss" className="text-slate-500">
                ✕
              </button>
            </div>
          )}
        </div>
      )}

      {itemFor && (
        <ItemModal
          title={`Other item: ${itemFor.trade.name}`}
          initial={itemFor.item}
          onClose={() => setItemFor(null)}
          onSubmit={(description, amountCents) =>
            save(() =>
              itemFor.item
                ? api.put<ProjectPlan>(`${base}/items/${itemFor.item.id}`, { description, amountCents })
                : api.post<ProjectPlan>(`${base}/phases/${itemFor.phase.id}/trades/${itemFor.trade.categoryId}/items`, { description, amountCents }),
            )
          }
        />
      )}

      {milestone && (
        <MilestoneModal
          milestone={milestone === "new" ? null : milestone}
          phases={plan.phases}
          onClose={() => setMilestone(null)}
          onSubmit={(body) =>
            save(() =>
              milestone === "new" ? api.post<ProjectPlan>(`${base}/milestones`, body) : api.put<ProjectPlan>(`${base}/milestones/${milestone.id}`, body),
            )
          }
          onDelete={milestone === "new" ? undefined : () => save(() => api.delete<ProjectPlan>(`${base}/milestones/${milestone.id}`))}
        />
      )}
    </div>
  );
}

function PercentInput({ bps, label, disabled, onSave }: { bps: number; label: string; disabled: boolean; onSave: (bps: number) => void }) {
  const shown = String(bps / 100);
  const [text, setText] = useState(shown);
  useEffect(() => setText(shown), [shown]);

  return (
    <label className="text-sm font-medium text-slate-700">
      {label} %
      <input
        inputMode="decimal"
        value={text}
        disabled={disabled}
        onChange={(e) => setText(e.target.value)}
        onFocus={(e) => e.currentTarget.select()}
        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        onBlur={() => {
          const next = Math.round(Number(text) * 100);
          if (!Number.isFinite(next) || next < 0) return setText(shown);
          if (next !== bps) onSave(next);
        }}
        className={`${field} mt-1`}
      />
    </label>
  );
}

function ItemModal({
  title,
  initial,
  onClose,
  onSubmit,
}: {
  title: string;
  initial?: { description: string | null; amountCents: number };
  onClose: () => void;
  onSubmit: (description: string, amountCents: number) => void;
}) {
  const [description, setDescription] = useState(initial?.description ?? "");
  const [amount, setAmount] = useState(initial ? centsToInputValue(initial.amountCents) : "");
  return (
    <Modal title={title} onClose={onClose}>
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          const cents = parseAmount(amount);
          if (!description.trim() || cents === null) return;
          onSubmit(description.trim(), cents);
          onClose();
        }}
      >
        <input required autoFocus value={description} onChange={(e) => setDescription(e.target.value)} className={field} placeholder="What is it? e.g. Dumpster" />
        <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} className={field} placeholder="Amount" />
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className={smallBtn}>
            Cancel
          </button>
          <button className="rounded-md bg-indigo-600 px-4 py-1.5 text-sm font-medium text-white">{initial ? "Save" : "Add"}</button>
        </div>
      </form>
    </Modal>
  );
}

function MilestoneModal({
  milestone,
  phases,
  onClose,
  onSubmit,
  onDelete,
}: {
  milestone: PlanMilestone | null;
  phases: PlanPhase[];
  onClose: () => void;
  onSubmit: (body: { label: string; timing: string; phaseId: string | null; amountCents: number | null }) => void;
  onDelete?: () => void;
}) {
  const [label, setLabel] = useState(milestone?.label ?? "");
  const [when, setWhen] = useState(
    milestone ? (milestone.timing === "BEFORE_PHASE" ? `P:${milestone.phaseId}` : milestone.timing) : "END",
  );
  const [amount, setAmount] = useState(milestone?.amountCents != null ? centsToInputValue(milestone.amountCents) : "");

  return (
    <Modal title={milestone ? "Edit payment" : "Add payment"} onClose={onClose}>
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          const typed = amount.trim() === "" ? null : parseAmount(amount);
          if (!label.trim() || (amount.trim() !== "" && typed === null)) return;
          const before = when.startsWith("P:");
          onSubmit({ label: label.trim(), timing: before ? "BEFORE_PHASE" : when, phaseId: before ? when.slice(2) : null, amountCents: typed });
          onClose();
        }}
      >
        <input required value={label} onChange={(e) => setLabel(e.target.value)} className={field} placeholder="Payment name" />
        <select value={when} onChange={(e) => setWhen(e.target.value)} className={field}>
          <option value="SIGNING">Due on signing</option>
          {phases.map((p) => (
            <option key={p.id} value={`P:${p.id}`}>
              Due before {p.name}
            </option>
          ))}
          <option value="END">Due at end of job</option>
        </select>
        <label className="text-sm font-medium text-slate-700">
          Amount
          <input
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className={`${field} mt-1`}
            placeholder={milestone ? `Suggested: ${formatCents(milestone.suggestedCents)}` : "Leave blank for the suggestion"}
          />
          <span className="mt-1 block text-xs font-normal text-slate-500">Leave blank to use the suggested figure, which follows the estimate.</span>
        </label>
        <div className="flex items-center justify-between gap-2">
          {onDelete ? (
            <button
              type="button"
              onClick={() => {
                onDelete();
                onClose();
              }}
              className="text-xs font-medium text-rose-600"
            >
              Remove payment
            </button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className={smallBtn}>
              Cancel
            </button>
            <button className="rounded-md bg-indigo-600 px-4 py-1.5 text-sm font-medium text-white">Save</button>
          </div>
        </div>
      </form>
    </Modal>
  );
}
