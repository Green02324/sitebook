// The new-job walkthrough: type → phases and trades → customer → payments.
// Nothing is saved until the last button, so backing around is free.

import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../api";
import { BackLink } from "../components/BackLink";
import { TradeAdder } from "../components/TradeAdder";
import type { Project, TemplatePhase, TemplatesResponse } from "../types";

interface PhaseChoice extends TemplatePhase {
  on: boolean;
}

interface Contact {
  name: string;
  phone: string;
  email: string;
}

interface MilestoneDraft {
  label: string;
  timing: "SIGNING" | "BEFORE_PHASE" | "END";
  phaseName: string;
  percent?: string;
}

const STEPS = ["Project type", "Phases & trades", "Customer", "Payments"];
const inputClass = "mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-base sm:text-sm";
const labelClass = "text-sm font-medium text-slate-700";
const card = "rounded-lg border border-slate-200 bg-white p-4";

// The phases to offer for the chosen types: the templates' phases ticked, and
// the rest of the standard list available but unticked.
function buildChoices(templates: TemplatesResponse, selected: string[]): PhaseChoice[] {
  const ticked = new Map<string, string[]>();
  for (const type of templates.types.filter((t) => selected.includes(t.name))) {
    for (const phase of type.phases) {
      const trades = ticked.get(phase.name) ?? [];
      ticked.set(phase.name, [...trades, ...phase.trades.filter((t) => !trades.includes(t))]);
    }
  }
  const choices: PhaseChoice[] = templates.standardPhases.map((p) => ({
    name: p.name,
    trades: ticked.get(p.name) ?? p.trades,
    on: ticked.has(p.name),
  }));
  for (const [name, trades] of ticked) {
    if (!choices.some((c) => c.name === name)) choices.push({ name, trades, on: true });
  }
  return choices;
}

function defaultMilestones(phases: PhaseChoice[]): MilestoneDraft[] {
  const names = phases.filter((p) => p.on).map((p) => p.name);
  const list: MilestoneDraft[] = [{ label: "Deposit", timing: "SIGNING", phaseName: "" }];
  // Draws before the second phase (so the deposit only funds the first) and
  // before Finish.
  for (const name of new Set([names[1], names.includes("Finish") ? "Finish" : undefined])) {
    if (name) list.push({ label: `Draw before ${name}`, timing: "BEFORE_PHASE", phaseName: name });
  }
  list.push({ label: "Final payment", timing: "END", phaseName: "" });
  return list;
}

export function NewProjectPage() {
  const navigate = useNavigate();
  const [templates, setTemplates] = useState<TemplatesResponse | null>(null);
  const [step, setStep] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [selected, setSelected] = useState<string[]>([]);
  const [newType, setNewType] = useState("");
  const [phases, setPhases] = useState<PhaseChoice[]>([]);
  // Which type selection `phases` was built from, so going back and forth
  // doesn't throw away edits unless the selection actually changed.
  const [builtFor, setBuiltFor] = useState<string | null>(null);
  const [customPhase, setCustomPhase] = useState("");
  // The one phase whose trades are open for editing.
  const [editingPhase, setEditingPhase] = useState<string | null>(null);
  const [managing, setManaging] = useState(false);
  const [edited, setEdited] = useState(false);
  const [saveTemplate, setSaveTemplate] = useState(false);

  const [name, setName] = useState("");
  const [jobNumber, setJobNumber] = useState("");
  const [address, setAddress] = useState("");
  const [summary, setSummary] = useState("");
  const [contacts, setContacts] = useState<Contact[]>([{ name: "", phone: "", email: "" }]);
  const [startDate, setStartDate] = useState("");
  const [targetDate, setTargetDate] = useState("");

  const [milestones, setMilestones] = useState<MilestoneDraft[]>([]);
  const [byPercent, setByPercent] = useState(false);

  useEffect(() => {
    api.get<TemplatesResponse>("/templates").then(setTemplates).catch((e) => setError((e as Error).message));
    api.get<{ jobNumber: string }>("/projects/next-job-number").then((r) => setJobNumber(r.jobNumber)).catch(() => {});
  }, []);

  const typeNames = [...selected, ...(newType.trim() ? [newType.trim()] : [])];
  const chosen = phases.filter((p) => p.on);
  const percentTotal = milestones.reduce((s, m) => s + Math.round((Number(m.percent) || 0) * 100), 0);
  const percentOk = !byPercent || milestones.length === 0 || percentTotal === 10000;
  // Saving back to a template is only unambiguous when there's exactly one.
  const templateTarget = typeNames.length === 1 ? typeNames[0] : null;
  const isNewType = Boolean(newType.trim()) && typeNames.length === 1;

  function toggleType(typeName: string) {
    setSelected((s) => (s.includes(typeName) ? s.filter((t) => t !== typeName) : [...s, typeName]));
  }

  function updatePhase(index: number, patch: Partial<PhaseChoice>) {
    setPhases((list) => list.map((p, i) => (i === index ? { ...p, ...patch } : p)));
    setEdited(true);
  }

  function next() {
    setError(null);
    if (step === 0) {
      if (typeNames.length === 0) return setError("Pick a project type, or type a new one.");
      const key = typeNames.join("|");
      if (builtFor !== key && templates) {
        setPhases(buildChoices(templates, selected));
        setBuiltFor(key);
        setEdited(false);
        setSaveTemplate(isNewType);
      }
    }
    if (step === 1 && chosen.length === 0) return setError("Tick at least one phase.");
    if (step === 2) {
      if (!name.trim()) return setError("Give the job a name.");
      if (milestones.length === 0) setMilestones(defaultMilestones(phases));
    }
    setStep((s) => s + 1);
    window.scrollTo(0, 0);
  }

  async function create() {
    setError(null);
    setSaving(true);
    const phasePayload = chosen.map((p) => ({ name: p.name, trades: p.trades }));
    const [first, ...others] = contacts;
    try {
      const project = await api.post<Project>("/projects/phased", {
        name,
        jobNumber,
        typeNames,
        phases: phasePayload,
        address,
        description: summary,
        clientName: first?.name,
        clientPhone: first?.phone,
        clientEmail: first?.email,
        extraContacts: others,
        startDate: startDate || null,
        targetCompletionDate: targetDate || null,
        drawMode: byPercent ? "PERCENT" : "AMOUNT",
        milestones: milestones.map((m) => ({
          label: m.label,
          timing: m.timing,
          phaseName: m.phaseName || null,
          percentBps: byPercent ? Math.round((Number(m.percent) || 0) * 100) : null,
        })),
      });
      if (saveTemplate && templateTarget) {
        // The job exists either way, so a template hiccup shouldn't strand the user here.
        await api.post("/templates", { name: templateTarget, phases: phasePayload }).catch(() => {});
      }
      navigate(`/projects/${project.id}/estimate`);
    } catch (e) {
      setError((e as Error).message);
      setSaving(false);
    }
  }

  async function deleteType(id: string, typeName: string) {
    if (!confirm(`Delete the "${typeName}" template? Jobs already created from it are not affected.`)) return;
    await api.delete(`/templates/${id}`);
    setSelected((s) => s.filter((t) => t !== typeName));
    setTemplates(await api.get<TemplatesResponse>("/templates"));
  }

  if (!templates) return <div className="text-sm text-slate-500">{error ?? "Loading…"}</div>;

  const library = templates.trades;

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-4">
      <div>
        <BackLink to="/projects" label="Cancel" />
      </div>
      <div>
        <h1 className="text-2xl font-bold text-slate-900">New Project</h1>
        <div className="text-sm text-slate-500">
          Step {step + 1} of {STEPS.length}: {STEPS[step]}
        </div>
        <div className="mt-2 flex gap-1">
          {STEPS.map((s, i) => (
            <div key={s} className={`h-1 flex-1 rounded-full ${i <= step ? "bg-indigo-600" : "bg-slate-200"}`} />
          ))}
        </div>
      </div>

      {step === 0 && (
        <div className={card}>
          <div className="mb-2 text-sm text-slate-600">Pick one, or more than one to combine them (kitchen and bathroom).</div>
          <div className="flex flex-col divide-y divide-slate-100">
            {templates.types.map((t) => (
              <div key={t.id} className="flex items-center justify-between gap-2 py-2">
                <label className="flex flex-1 items-center gap-3 text-sm text-slate-800">
                  <input type="checkbox" className="h-5 w-5 shrink-0" checked={selected.includes(t.name)} onChange={() => toggleType(t.name)} />
                  {t.name}
                </label>
                {managing && (
                  <button onClick={() => deleteType(t.id, t.name)} className="px-2 text-xs font-medium text-rose-600">
                    Delete
                  </button>
                )}
              </div>
            ))}
          </div>
          <button onClick={() => setManaging((m) => !m)} className="mt-2 text-xs text-slate-500">
            {managing ? "Done" : "Remove a template…"}
          </button>
          <label className={`${labelClass} mt-3 block`}>
            Not listed? Add a new type
            <input value={newType} onChange={(e) => setNewType(e.target.value)} className={inputClass} placeholder="e.g. Garage conversion" />
          </label>
        </div>
      )}

      {step === 1 && (
        <>
          <div className="text-sm text-slate-600">Untick what this job doesn't need. Tap a phase's trades to change them.</div>
          <div className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white">
            {phases.map((p, i) => {
              const editing = editingPhase === p.name && p.on;
              return (
                <div key={p.name} className="px-4 py-3">
                  <div className="flex items-start gap-3">
                    <input
                      type="checkbox"
                      className="mt-0.5 h-5 w-5 shrink-0"
                      checked={p.on}
                      onChange={() => updatePhase(i, { on: !p.on })}
                      aria-label={p.name}
                    />
                    <button
                      className="min-w-0 flex-1 text-left"
                      onClick={() => {
                        if (!p.on) return updatePhase(i, { on: true });
                        setEditingPhase(editing ? null : p.name);
                      }}
                      aria-expanded={editing}
                    >
                      <span className={`flex justify-between gap-2 text-sm font-medium ${p.on ? "text-slate-900" : "text-slate-500"}`}>
                        {p.name}
                        {p.on && <span className="shrink-0 text-xs text-indigo-600">{editing ? "Done" : "Edit"}</span>}
                      </span>
                      {!editing && <span className="block text-xs text-slate-500">{p.trades.join(", ") || "No trades yet"}</span>}
                    </button>
                  </div>
                  {editing && (
                    <div className="mt-2 pl-8">
                      <div className="mb-2 flex flex-wrap gap-2">
                        {p.trades.map((t) => (
                          <button
                            key={t}
                            onClick={() => updatePhase(i, { trades: p.trades.filter((x) => x !== t) })}
                            className="inline-flex items-center gap-2 rounded-full bg-slate-100 px-3 py-1.5 text-sm text-slate-700"
                            aria-label={`Remove ${t} from ${p.name}`}
                          >
                            {t} <span className="text-slate-500">✕</span>
                          </button>
                        ))}
                      </div>
                      <TradeAdder library={library} existing={p.trades} onAdd={(t) => updatePhase(i, { trades: [...p.trades, t] })} />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              const phaseName = customPhase.trim();
              if (!phaseName || phases.some((p) => p.name.toLowerCase() === phaseName.toLowerCase())) return;
              setPhases((list) => [...list, { name: phaseName, trades: [], on: true }]);
              setEditingPhase(phaseName);
              setCustomPhase("");
              setEdited(true);
            }}
          >
            <input value={customPhase} onChange={(e) => setCustomPhase(e.target.value)} className={`${inputClass} mt-0 flex-1`} placeholder="Add another phase" />
            <button className="rounded-md border border-slate-300 px-3 text-sm font-medium text-slate-700">Add</button>
          </form>
        </>
      )}

      {step === 2 && (
        <div className={`${card} flex flex-col gap-3`}>
          <label className={labelClass}>
            Job name
            <input value={name} onChange={(e) => setName(e.target.value)} className={inputClass} placeholder="e.g. Smith Addition" />
          </label>
          <label className={labelClass}>
            Job number
            <input value={jobNumber} onChange={(e) => setJobNumber(e.target.value)} className={inputClass} />
          </label>
          <label className={labelClass}>
            Project address
            <input value={address} onChange={(e) => setAddress(e.target.value)} className={inputClass} />
          </label>
          {contacts.map((c, i) => {
            const set = (patch: Partial<Contact>) => setContacts((list) => list.map((x, j) => (j === i ? { ...x, ...patch } : x)));
            return (
              <div key={i} className="flex flex-col gap-2 border-t border-slate-100 pt-3">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-slate-900">Client {contacts.length > 1 ? i + 1 : ""}</span>
                  {i > 0 && (
                    <button onClick={() => setContacts((list) => list.filter((_, j) => j !== i))} className="text-xs text-rose-600">
                      Remove
                    </button>
                  )}
                </div>
                <input value={c.name} onChange={(e) => set({ name: e.target.value })} className={inputClass} placeholder="Name" aria-label="Client name" />
                <input type="tel" value={c.phone} onChange={(e) => set({ phone: e.target.value })} className={inputClass} placeholder="Phone" aria-label="Client phone" />
                <input type="email" value={c.email} onChange={(e) => set({ email: e.target.value })} className={inputClass} placeholder="Email" aria-label="Client email" />
              </div>
            );
          })}
          <button onClick={() => setContacts((l) => [...l, { name: "", phone: "", email: "" }])} className="self-start text-sm font-medium text-indigo-600">
            + Add another client
          </button>
          <label className={labelClass}>
            Project summary
            <textarea value={summary} onChange={(e) => setSummary(e.target.value)} rows={4} className={inputClass} />
            <span className="mt-1 block text-xs font-normal text-slate-500">This prints on the client's estimate.</span>
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className={labelClass}>
              Start date
              <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className={inputClass} />
            </label>
            <label className={labelClass}>
              Target finish
              <input type="date" value={targetDate} onChange={(e) => setTargetDate(e.target.value)} className={inputClass} />
            </label>
          </div>
        </div>
      )}

      {step === 3 && (
        <>
          <div className="text-sm text-slate-600">When should each payment be requested? Amounts are suggested from your estimate, and you can change them there.</div>
          <label className="flex items-center gap-3 text-sm text-slate-700">
            <input type="checkbox" className="h-5 w-5 shrink-0" checked={byPercent} onChange={(e) => setByPercent(e.target.checked)} />
            Set payments as percentages of the price
          </label>
          {milestones.map((m, i) => {
            const set = (patch: Partial<MilestoneDraft>) => setMilestones((list) => list.map((x, j) => (j === i ? { ...x, ...patch } : x)));
            return (
              <div key={i} className={`${card} flex flex-col gap-2`}>
                <div className="flex gap-2">
                  <div className="min-w-0 flex-1">
                    <input value={m.label} onChange={(e) => set({ label: e.target.value })} className={inputClass} aria-label="Payment name" />
                  </div>
                  {byPercent && (
                    <div className="w-24 shrink-0">
                      <input
                        inputMode="decimal"
                        value={m.percent ?? ""}
                        onChange={(e) => set({ percent: e.target.value })}
                        className={`${inputClass} text-right`}
                        placeholder="%"
                        aria-label="Percent"
                      />
                    </div>
                  )}
                </div>
                <select
                  value={m.timing === "BEFORE_PHASE" ? `P:${m.phaseName}` : m.timing}
                  onChange={(e) => {
                    const v = e.target.value;
                    if (v.startsWith("P:")) set({ timing: "BEFORE_PHASE", phaseName: v.slice(2) });
                    else set({ timing: v as "SIGNING" | "END", phaseName: "" });
                  }}
                  className={inputClass}
                  aria-label="When it is due"
                >
                  <option value="SIGNING">Due on signing</option>
                  {chosen.map((p) => (
                    <option key={p.name} value={`P:${p.name}`}>
                      Due before {p.name}
                    </option>
                  ))}
                  <option value="END">Due at end of job</option>
                </select>
                <button onClick={() => setMilestones((l) => l.filter((_, j) => j !== i))} className="self-start text-xs text-rose-600">
                  Remove payment
                </button>
              </div>
            );
          })}
          <button
            onClick={() => setMilestones((l) => [...l, { label: `Payment ${l.length + 1}`, timing: "END", phaseName: "" }])}
            className="self-start text-sm font-medium text-indigo-600"
          >
            + Add a payment
          </button>
          {byPercent && (
            <div className={`rounded-md px-3 py-2 text-sm font-medium ${percentOk ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-800"}`}>
              Total {percentTotal / 100}%{!percentOk && " — must add up to 100%"}
            </div>
          )}
          {templateTarget && (edited || isNewType) && (
            <label className={`${card} flex items-start gap-3 text-sm text-slate-700`}>
              <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0" checked={saveTemplate} onChange={(e) => setSaveTemplate(e.target.checked)} />
              <span>
                {isNewType ? `Save these phases and trades as a "${templateTarget}" template` : `Update the "${templateTarget}" template with these phases and trades`}
              </span>
            </label>
          )}
        </>
      )}

      {error && <div className="text-sm text-rose-600">{error}</div>}

      <div className="sticky bottom-0 -mx-1 flex justify-between gap-3 bg-slate-50 px-1 py-3">
        <button
          onClick={() => {
            setError(null);
            setStep((s) => s - 1);
          }}
          disabled={step === 0}
          className="rounded-md border border-slate-300 px-5 py-2.5 text-sm font-medium text-slate-700 disabled:opacity-40"
        >
          Back
        </button>
        {step < STEPS.length - 1 ? (
          <button onClick={next} className="rounded-md bg-indigo-600 px-6 py-2.5 text-sm font-semibold text-white">
            Next
          </button>
        ) : (
          <button onClick={create} disabled={saving || !percentOk} className="rounded-md bg-indigo-600 px-6 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
            {saving ? "Creating…" : "Create project"}
          </button>
        )}
      </div>
    </div>
  );
}
