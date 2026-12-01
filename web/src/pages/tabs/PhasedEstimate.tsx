// The estimate for a job set up through the walkthrough: phases, trades and
// their line items, with profit and contingency on each phase.
// Figures save as you leave each box, and every save returns the whole plan.

import { useEffect, useState } from "react";
import { useOutletContext } from "react-router-dom";
import { api, fetchBlob } from "../../api";
import { useView, withViewParams } from "../../context/ViewContext";
import { TradeAdder } from "../../components/TradeAdder";
import { TradeSheet } from "../../components/TradeSheet";
import { ScheduleEditor } from "../../components/ScheduleEditor";
import { LineSheet, type LineValues } from "../../components/LineSheet";
import { phaseLabel } from "../../lib/phase";
import { centsToInputValue, formatCents, parseMoney } from "../../lib/money";
import type { ProjectDetailContext } from "../ProjectDetail";
import type { PlanLine, PlanMilestone, PlanPhase, PlanTrade, ProjectPlan, TemplatesResponse } from "../../types";

const card = "rounded-lg border border-slate-200 bg-white";
const field = "w-full rounded-md border border-slate-300 px-3 py-2 text-base sm:py-1.5 sm:text-sm";
const smallBtn = "rounded-md border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50";

const parseAmount = (text: string) => (text.trim() === "" ? 0 : parseMoney(text));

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

// Title, the "Quote In" tick, then the amount.
const ROW = "grid grid-cols-[minmax(0,1fr)_2.75rem_6.5rem] items-center gap-2 sm:grid-cols-[minmax(0,1fr)_5rem_9rem]";

const KIND_LABELS = { LABOR: "Labor", MATERIAL: "Material", OTHER: "Other" };

function dueLabel(phases: PlanPhase[], phaseId: string | null): string {
  const index = phases.findIndex((p) => p.id === phaseId);
  return index < 0 ? "a removed phase" : phaseLabel(index, phases[index].name);
}

interface TemplateChange {
  op: "addTrade" | "removeTrade" | "addPhase" | "removePhase";
  phaseName: string;
  trade?: string;
}

export function PhasedEstimate() {
  const { project, readOnly, reloadCategories, tradesVersion } = useOutletContext<ProjectDetailContext>();
  const view = useView();
  const base = `/projects/${project.id}/plan`;
  const [plan, setPlan] = useState<ProjectPlan | null>(null);
  const [library, setLibrary] = useState<string[]>([]);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [editingPhase, setEditingPhase] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<TemplateChange | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [newPhase, setNewPhase] = useState("");
  const [sheet, setSheet] = useState<{ phase: PlanPhase; trade: PlanTrade } | null>(null);
  const [editingSchedule, setEditingSchedule] = useState(false);
  // `parent` is set when adding a sub-line under it.
  const [lineFor, setLineFor] = useState<{ phase: PlanPhase; trade: PlanTrade; line?: PlanLine; parent?: PlanLine } | null>(null);
  // Whether the client's copy shows a price per phase; remembered on this device.
  const [phaseCosts, setPhaseCosts] = useState(() => {
    try {
      return localStorage.getItem("sitebook-phase-costs") === "yes";
    } catch {
      return false;
    }
  });
  function togglePhaseCosts(next: boolean) {
    setPhaseCosts(next);
    try {
      localStorage.setItem("sitebook-phase-costs", next ? "yes" : "no");
    } catch {
      // not remembered, but still applies now
    }
  }

  useEffect(() => {
    api
      .get<ProjectPlan>(withViewParams(base, view))
      .then(setPlan)
      .catch((e) => setError((e as Error).message));
    if (!readOnly) api.get<TemplatesResponse>("/templates").then((t) => setLibrary(t.trades)).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.id, view.targetUserId, view.readOnly, tradesVersion]);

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
      const url = URL.createObjectURL(await fetchBlob(withViewParams(`${base}/client-pdf${phaseCosts ? "?phaseCosts=true" : ""}`, view)));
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
  const scheduled = plan.milestones.reduce((sum, m) => sum + m.dueCents, 0);
  const gap = totals.priceCents - scheduled;
  const dueAt = (m: PlanMilestone) =>
    m.timing === "SIGNING" ? -1 : m.timing === "END" ? plan.phases.length : plan.phases.findIndex((p) => p.id === m.phaseId);
  const payments = [...plan.milestones].sort((a, b) => dueAt(a) - dueAt(b));

  return (
    <div className="flex flex-col gap-3">
      {/* The number that matters stays on screen while pricing. */}
      <div className="sticky top-0 z-10 -mx-1 rounded-lg border border-slate-200 bg-white px-4 py-3">
        <div className="flex items-center justify-between gap-3">
          <div>
            <div className="text-xs text-slate-500">Client price</div>
            <div className="text-xl font-bold text-slate-900">{formatCents(totals.priceCents)}</div>
          </div>
          <button onClick={openClientPdf} className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white">
            Client estimate
          </button>
        </div>
        <label className="mt-1 flex items-center justify-end gap-2 text-xs text-slate-600">
          <input type="checkbox" className="h-4 w-4" checked={phaseCosts} onChange={(e) => togglePhaseCosts(e.target.checked)} />
          Show a price for each phase
        </label>
      </div>

      <div className={`${card} p-4`}>
        <div className="grid grid-cols-2 items-start gap-3">
          <MarkupInput
            label="Profit"
            bps={plan.profitBps}
            fixedCents={plan.profitFixedCents}
            effectiveCents={totals.profitCents}
            totals={totals}
            disabled={readOnly}
            onPercent={(profitBps) => save(() => api.put<ProjectPlan>(`${base}/settings`, { profitBps }))}
            onAmount={(profitFixedCents) => save(() => api.put<ProjectPlan>(`${base}/settings`, { profitFixedCents }))}
          />
          <MarkupInput
            label="Contingency"
            bps={plan.contingencyBps}
            fixedCents={plan.contingencyFixedCents}
            effectiveCents={totals.contingencyCents}
            totals={totals}
            disabled={readOnly}
            onPercent={(contingencyBps) => save(() => api.put<ProjectPlan>(`${base}/settings`, { contingencyBps }))}
            onAmount={(contingencyFixedCents) => save(() => api.put<ProjectPlan>(`${base}/settings`, { contingencyFixedCents }))}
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
                {isOpen ? "▾" : "▸"} {phaseLabel(index, phase.name)}
              </span>
              <span className="text-sm font-semibold text-slate-900">{formatCents(phase.priceCents)}</span>
            </button>

            {isOpen && (
              <div className="border-t border-slate-100 pb-3">
                {phase.trades.length > 0 && (
                  <div className={`${ROW} border-b border-slate-200 px-3 py-1 text-[10px] font-semibold uppercase tracking-wide text-slate-500 sm:px-4`}>
                    <span>Line item</span>
                    <span className="text-center leading-tight">Quote In</span>
                    <span className="text-right">Amount</span>
                  </div>
                )}
                {phase.trades.map((trade) => {
                  const mains = trade.lines.filter((l) => !l.parentId);
                  // One thing to price: the trade row is that line, with no
                  // second row underneath repeating it.
                  const solo = mains.length <= 1;
                  const only = solo ? mains[0] : undefined;
                  const update = (line: PlanLine, body: Partial<LineValues>) => save(() => api.put<ProjectPlan>(`${base}/items/${line.id}`, body));

                  const quote = (line: PlanLine) => (
                    <input
                      type="checkbox"
                      className="h-5 w-5 justify-self-center accent-emerald-600"
                      checked={line.quoted}
                      disabled={readOnly}
                      onChange={(e) => update(line, { quoted: e.target.checked })}
                      aria-label={`Quote In for ${line.title}`}
                    />
                  );
                  const amount = (line: PlanLine) =>
                    readOnly || line.hasSubs ? (
                      <span className={`text-right text-sm text-slate-700 ${line.hasSubs ? "font-semibold" : ""}`}>{formatCents(line.totalCents)}</span>
                    ) : (
                      <MoneyInput cents={line.amountCents} label={`${trade.name} ${line.title}`} onSave={(amountCents) => update(line, { amountCents })} />
                    );
                  const notes = (line: PlanLine) =>
                    line.notes && (
                      <button
                        disabled={readOnly}
                        onClick={() => setLineFor({ phase, trade, line })}
                        className="mt-1 block w-full whitespace-pre-line text-left text-xs text-amber-700"
                      >
                        {line.notes}
                      </button>
                    );
                  const addSub = (line: PlanLine) =>
                    !readOnly && (
                      <button onClick={() => setLineFor({ phase, trade, parent: line })} className="text-xs font-medium text-indigo-600">
                        + Sub-line
                      </button>
                    );
                  const row = (line: PlanLine) => (
                    <div
                      key={line.id}
                      className={`border-t border-slate-100 py-1.5 pr-3 sm:pr-4 ${line.parentId ? "ml-4 border-l-2 border-l-slate-200 pl-2" : "pl-3 sm:pl-4"}`}
                    >
                      <div className={ROW}>
                        <div className="min-w-0">
                          <button disabled={readOnly} onClick={() => setLineFor({ phase, trade, line })} className="block text-left text-sm text-slate-800">
                            {line.title}
                          </button>
                          <div className="flex items-center gap-2 text-xs text-slate-500">
                            {KIND_LABELS[line.kind]}
                            {!line.parentId && addSub(line)}
                          </div>
                        </div>
                        {quote(line)}
                        {amount(line)}
                      </div>
                      {notes(line)}
                    </div>
                  );
                  const heading = (
                    <button disabled={readOnly} onClick={() => setSheet({ phase, trade })} className="min-w-0 text-left" aria-label={`Edit ${trade.name}`}>
                      <span className="text-sm font-semibold text-slate-900 underline decoration-slate-300 underline-offset-4">{trade.name}</span>
                      {trade.sqft ? <span className="ml-2 text-xs text-slate-500">{trade.sqft.toLocaleString()} sq ft</span> : null}
                    </button>
                  );
                  const tradeNotes = trade.notes && <div className="whitespace-pre-line pt-1 text-xs text-amber-700">{trade.notes}</div>;

                  if (solo) {
                    return (
                      <div key={trade.categoryId} className="border-b border-slate-200">
                        <div className="px-3 py-2 sm:px-4">
                          <div className={ROW}>
                            <div className="min-w-0">
                              {heading}
                              <div className="flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
                                {only && only.title.toLowerCase() !== trade.name.toLowerCase() && <span>{only.title}</span>}
                                {only && !readOnly && (
                                  <button onClick={() => setLineFor({ phase, trade, line: only })} className="text-xs font-medium text-slate-500">
                                    Notes
                                  </button>
                                )}
                                {only && addSub(only)}
                              </div>
                            </div>
                            {only ? quote(only) : <span />}
                            {only ? (
                              amount(only)
                            ) : readOnly ? (
                              <span />
                            ) : (
                              <MoneyInput
                                cents={0}
                                label={trade.name}
                                onSave={(amountCents) =>
                                  save(() =>
                                    api.post<ProjectPlan>(`${base}/phases/${phase.id}/trades/${trade.categoryId}/items`, {
                                      title: trade.name,
                                      kind: "OTHER",
                                      amountCents,
                                    }),
                                  )
                                }
                              />
                            )}
                          </div>
                          {tradeNotes}
                          {only && notes(only)}
                        </div>
                        {only && trade.lines.filter((l) => l.parentId === only.id).map(row)}
                      </div>
                    );
                  }

                  return (
                    <div key={trade.categoryId} className="border-b border-slate-200">
                      <div className="bg-slate-50 px-3 py-2 sm:px-4">
                        <div className="flex items-baseline justify-between gap-3">
                          {heading}
                          <span className="text-sm font-semibold text-slate-700">{trade.totalCents ? formatCents(trade.totalCents) : ""}</span>
                        </div>
                        {tradeNotes}
                      </div>
                      {trade.lines.map(row)}
                      {!readOnly && (
                        <button onClick={() => setLineFor({ phase, trade })} className="px-3 py-2 text-xs font-medium text-indigo-600 sm:px-4">
                          + Add line to {trade.name}
                        </button>
                      )}
                    </div>
                  );
                })}
                {phase.trades.length === 0 && <div className="px-4 py-3 text-sm text-slate-500">No trades in this phase yet.</div>}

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
          <button onClick={() => setEditingSchedule(true)} className={smallBtn}>
            Edit schedule
          </button>
        )}
      </div>
      <button disabled={readOnly} onClick={() => setEditingSchedule(true)} className={`${card} divide-y divide-slate-100 text-left`}>
        {payments.map((m) => (
          <span key={m.id} className="flex items-center justify-between gap-3 px-4 py-3">
            <span className="min-w-0">
              <span className="block text-sm font-medium text-slate-800">{m.label}</span>
              <span className="block text-xs text-slate-500">
                {m.timing === "SIGNING"
                  ? "Due on signing"
                  : m.timing === "END"
                    ? "Due at end of job"
                    : `Due before ${dueLabel(plan.phases, m.phaseId)}`}
              </span>
            </span>
            <span className="text-right">
              <span className="block text-sm font-semibold text-slate-900">{formatCents(m.dueCents)}</span>
              <span className="block text-xs text-slate-500">
                {plan.drawMode === "PERCENT" ? `${(m.percentBps ?? 0) / 100}%` : m.amountCents === null ? "suggested" : "your amount"}
              </span>
            </span>
          </span>
        ))}
        {plan.milestones.length === 0 && <span className="block px-4 py-4 text-sm text-slate-500">No payments scheduled.</span>}
      </button>
      {plan.milestones.length > 0 && gap !== 0 && totals.priceCents > 0 && (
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

      {lineFor && (
        <LineSheet
          heading={`${lineFor.trade.name} · ${phaseLabel(plan.phases.findIndex((p) => p.id === lineFor.phase.id), lineFor.phase.name)}`}
          line={lineFor.line}
          parentTitle={lineFor.parent?.title}
          // The first sub-line starts with the main line's figure, so it isn't lost.
          startKind={lineFor.parent?.kind}
          startCents={lineFor.parent && !lineFor.parent.hasSubs ? lineFor.parent.amountCents : 0}
          onClose={() => setLineFor(null)}
          onSave={(values) =>
            save(() =>
              lineFor.line
                ? api.put<ProjectPlan>(`${base}/items/${lineFor.line.id}`, values)
                : api.post<ProjectPlan>(`${base}/phases/${lineFor.phase.id}/trades/${lineFor.trade.categoryId}/items`, { ...values, parentId: lineFor.parent?.id }),
            )
          }
          onDelete={lineFor.line ? () => save(() => api.delete<ProjectPlan>(`${base}/items/${lineFor.line!.id}`)) : undefined}
        />
      )}

      {sheet && (
        <TradeSheet
          base={base}
          phaseId={sheet.phase.id}
          phaseName={phaseLabel(plan.phases.findIndex((p) => p.id === sheet.phase.id), sheet.phase.name)}
          trade={sheet.trade}
          onClose={() => setSheet(null)}
          onSaved={(next, renamed) => {
            setPlan(next);
            if (renamed) reloadCategories();
          }}
          onRemove={() =>
            save(() => api.delete<ProjectPlan>(`${base}/phases/${sheet.phase.id}/trades/${sheet.trade.categoryId}`), {
              op: "removeTrade",
              phaseName: sheet.phase.name,
              trade: sheet.trade.name,
            })
          }
        />
      )}

      {editingSchedule && (
        <ScheduleEditor
          plan={{ ...plan, milestones: payments }}
          phases={plan.phases}
          onClose={() => setEditingSchedule(false)}
          onSave={(body) => save(() => api.put<ProjectPlan>(`${base}/schedule`, body))}
        />
      )}
    </div>
  );
}

// Profit or contingency as a percentage of cost or as a flat figure, whichever
// is easier to think in. The other ways of reading it are worked out underneath.
function MarkupInput({
  label,
  bps,
  fixedCents,
  effectiveCents,
  totals,
  disabled,
  onPercent,
  onAmount,
}: {
  label: string;
  bps: number;
  fixedCents: number | null;
  effectiveCents: number;
  totals: ProjectPlan["totals"];
  disabled: boolean;
  onPercent: (bps: number) => void;
  onAmount: (cents: number) => void;
}) {
  const saved = fixedCents !== null ? "AMOUNT" : "PERCENT";
  const [mode, setMode] = useState<"PERCENT" | "AMOUNT">(saved);
  const shown = mode === "PERCENT" ? String(bps / 100) : centsToInputValue(fixedCents ?? effectiveCents);
  const [text, setText] = useState(shown);
  useEffect(() => setText(shown), [shown]);

  const { linesCents, priceCents } = totals;
  const share = (whole: number) => (whole ? `${((effectiveCents / whole) * 100).toFixed(1)}%` : "—");

  function commit() {
    if (mode === "PERCENT") {
      const next = Math.round(Number(text) * 100);
      if (!Number.isFinite(next) || next < 0) return setText(shown);
      if (next !== bps || saved !== "PERCENT") onPercent(next);
    } else {
      const next = parseMoney(text);
      if (next === null) return setText(shown);
      if (next !== fixedCents) onAmount(next);
    }
  }

  // Switching keeps the same money: 10% of $100,000 becomes $10,000.
  function choose(next: "PERCENT" | "AMOUNT") {
    if (next === mode || disabled) return;
    setMode(next);
    if (next === "AMOUNT") onAmount(effectiveCents);
    else onPercent(linesCents ? Math.round((effectiveCents / linesCents) * 10000) : bps);
  }

  return (
    <div>
      <div className="flex items-center justify-between gap-1">
        <span className="text-sm font-medium text-slate-700">{label}</span>
        <span className="flex rounded-md bg-slate-100 p-0.5" role="group" aria-label={`Set ${label.toLowerCase()} by`}>
          {(["PERCENT", "AMOUNT"] as const).map((m) => (
            <button
              key={m}
              onClick={() => choose(m)}
              aria-pressed={mode === m}
              className={`rounded px-2 text-xs font-semibold ${mode === m ? "bg-indigo-600 text-white" : "text-slate-600"}`}
            >
              {m === "PERCENT" ? "%" : "$"}
            </button>
          ))}
        </span>
      </div>
      <input
        inputMode="decimal"
        value={text}
        disabled={disabled}
        onChange={(e) => setText(e.target.value)}
        onFocus={(e) => e.currentTarget.select()}
        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        onBlur={commit}
        aria-label={`${label} ${mode === "PERCENT" ? "percent" : "dollars"}`}
        className={`${field} mt-1`}
      />
      <div className="mt-1 text-xs text-slate-500">
        {mode === "PERCENT" ? `= ${formatCents(effectiveCents)}` : `= ${share(linesCents)} on cost`}
        <span className="block">{share(priceCents)} of the price</span>
      </div>
    </div>
  );
}
