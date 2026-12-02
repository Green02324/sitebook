// The new-job walkthrough: project info → project type → the planned estimate →
// payments. Nothing is saved until the last button, so backing around is free.

import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../api";
import { BackLink } from "../components/BackLink";
import { phaseLabel } from "../lib/phase";
import type { OutlinePhase, Project, TemplatesResponse } from "../types";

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

interface Outline {
  source: "ai" | "standard";
  notice?: string;
  phases: OutlinePhase[];
}

const STEPS = ["Project info", "Project type", "Describe the work", "Review estimate", "Payments"];
const PROJECT_TYPES = [
  "Addition",
  "Kitchen Remodel",
  "Bathroom Remodel",
  "Kitchen and Bathroom Remodel",
  "Finished Basement",
  "Detached ADU",
  "Roofing",
  "Siding",
  "Window Replacement",
];
// Which of the saved starter templates each type draws on.
const TEMPLATES_FOR: Record<string, string[]> = {
  "Kitchen and Bathroom Remodel": ["Kitchen Remodel", "Bathroom Remodel"],
  "Window Replacement": ["Replacement Windows"],
};
const OTHER = "__other__";

const inputClass = "mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-base sm:text-sm";
const labelClass = "text-sm font-medium text-slate-700";
const card = "rounded-lg border border-slate-200 bg-white p-4";

const tradeKey = (phase: string, trade: string) => `${phase}|${trade}`;

function defaultMilestones(names: string[]): MilestoneDraft[] {
  const list: MilestoneDraft[] = [{ label: "Deposit", timing: "SIGNING", phaseName: "" }];
  // Draws before the second phase (so the deposit only funds the first) and
  // before Finish.
  const draws = [...new Set([names[1], names.includes("Finish") ? "Finish" : undefined])].filter((n): n is string => Boolean(n));
  draws.forEach((name, i) => list.push({ label: `Draw ${i + 1}`, timing: "BEFORE_PHASE", phaseName: name }));
  list.push({ label: "Final payment", timing: "END", phaseName: "" });
  return list;
}

export function NewProjectPage() {
  const navigate = useNavigate();
  const [step, setStep] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [name, setName] = useState("");
  const [jobNumber, setJobNumber] = useState("");
  const [address, setAddress] = useState("");
  // The summary prints on the client's copy; the description only builds the line items.
  const [summary, setSummary] = useState("");
  const [scope, setScope] = useState("");
  const [contacts, setContacts] = useState<Contact[]>([{ name: "", phone: "", email: "" }]);
  const [startDate, setStartDate] = useState("");
  const [targetDate, setTargetDate] = useState("");

  const [savedTypes, setSavedTypes] = useState<string[]>([]);
  const [type, setType] = useState("");
  const [otherType, setOtherType] = useState("");

  const [outline, setOutline] = useState<Outline | null>(null);
  // What the outline was planned from, so Back and Next don't re-plan.
  const [plannedFor, setPlannedFor] = useState("");
  const [planning, setPlanning] = useState(false);
  const [excluded, setExcluded] = useState<Set<string>>(new Set());

  const [milestones, setMilestones] = useState<MilestoneDraft[]>([]);
  const [byPercent, setByPercent] = useState(false);

  useEffect(() => {
    api.get<{ jobNumber: string }>("/projects/next-job-number").then((r) => setJobNumber(r.jobNumber)).catch(() => {});
    // The user's own templates show up as extra project types.
    api
      .get<TemplatesResponse>("/templates")
      .then((t) => {
        const builtIn = new Set([...PROJECT_TYPES, "Replacement Windows"]);
        setSavedTypes(t.types.map((x) => x.name).filter((n) => !builtIn.has(n)));
      })
      .catch(() => {});
  }, []);

  const typeName = type === OTHER ? otherType.trim() : type;
  const templateNames = type === OTHER ? [] : (TEMPLATES_FOR[type] ?? [type]);

  // What will actually be created: everything planned that wasn't unticked.
  const chosen: OutlinePhase[] = (outline?.phases ?? [])
    .map((p) => ({ name: p.name, trades: p.trades.filter((t) => !excluded.has(tradeKey(p.name, t.name))) }))
    .filter((p) => p.trades.length > 0);

  const percentTotal = milestones.reduce((s, m) => s + Math.round((Number(m.percent) || 0) * 100), 0);
  const percentOk = !byPercent || milestones.length === 0 || percentTotal === 10000;

  async function plan() {
    setPlanning(true);
    setError(null);
    try {
      const result = await api.post<Outline>("/estimate-outline", {
        title: name,
        projectType: typeName,
        templateNames,
        details: scope,
      });
      setOutline(result);
      setExcluded(new Set());
      setPlannedFor(`${name}|${typeName}|${scope}`);
      setMilestones([]);
    } catch (e) {
      setOutline(null);
      setError((e as Error).message);
    } finally {
      setPlanning(false);
    }
  }

  function next() {
    setError(null);
    if (step === 0 && !name.trim()) return setError("Give the project a name.");
    if (step === 1 && !typeName) return setError("Choose a project type.");
    if (step === 2 && (!outline || plannedFor !== `${name}|${typeName}|${scope}`)) plan();
    if (step === 3) {
      if (chosen.length === 0) return setError("Keep at least one category.");
      // Re-suggest if a phase a payment was waiting on has been unticked.
      const names = chosen.map((p) => p.name);
      if (milestones.length === 0 || milestones.some((m) => m.timing === "BEFORE_PHASE" && !names.includes(m.phaseName))) {
        setMilestones(defaultMilestones(names));
      }
    }
    setStep((s) => s + 1);
    document.querySelector("main")?.scrollTo(0, 0);
  }

  async function create() {
    setError(null);
    setSaving(true);
    const [first, ...others] = contacts;
    try {
      const project = await api.post<Project>("/projects/phased", {
        name,
        jobNumber,
        typeNames: templateNames,
        phases: chosen,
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
      navigate(`/projects/${project.id}/estimate`);
    } catch (e) {
      setError((e as Error).message);
      setSaving(false);
    }
  }

  function toggle(keys: string[], include: boolean) {
    setExcluded((current) => {
      const next = new Set(current);
      for (const key of keys) {
        if (include) next.delete(key);
        else next.add(key);
      }
      return next;
    });
  }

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
        <div className={`${card} flex flex-col gap-3`}>
          <label className={labelClass}>
            Project name (required)
            <input autoFocus value={name} onChange={(e) => setName(e.target.value)} className={inputClass} placeholder="e.g. Smith Addition" />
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
            <textarea
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              rows={4}
              className={inputClass}
              placeholder="A short description for the client, e.g. Two-story addition with a new kitchen, mudroom and half bath."
            />
            <span className="mt-1 block text-xs font-normal text-slate-400">
              This prints on the client's estimate and contract as the project summary. It isn't used to build the line items.
            </span>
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

      {step === 2 && (
        <div className={`${card} flex flex-col gap-3`}>
          <label className={labelClass}>
            Project description
            <textarea
              autoFocus
              value={scope}
              onChange={(e) => setScope(e.target.value)}
              rows={12}
              className={inputClass}
              placeholder="Describe the work in as much detail as you can, so the line items can be predicted accurately: size, rooms, what's being removed, foundation, windows and doors, finishes, subcontractors, and anything unusual about the site."
            />
            <span className="mt-1 block text-xs font-normal text-slate-400">
              Used only to build your line items, along with the project name and type, and may be sent to the AI service. It doesn't print on the client's copy.
            </span>
          </label>
        </div>
      )}

      {step === 1 && (
        <div className={card}>
          <div className="flex flex-col divide-y divide-slate-100">
            {[...PROJECT_TYPES, ...savedTypes, OTHER].map((t) => (
              <label key={t} className="flex items-center gap-3 py-2.5 text-sm text-slate-800">
                <input type="radio" name="type" className="h-5 w-5 shrink-0" checked={type === t} onChange={() => setType(t)} />
                {t === OTHER ? "Something else" : t}
              </label>
            ))}
          </div>
          {type === OTHER && (
            <input value={otherType} onChange={(e) => setOtherType(e.target.value)} className={inputClass} placeholder="e.g. Garage conversion" aria-label="Project type" />
          )}
        </div>
      )}

      {step === 3 &&
        (planning ? (
          <div className={`${card} text-center text-sm text-slate-600`} role="status">
            <div className="mx-auto mb-3 h-8 w-8 animate-spin rounded-full border-4 border-slate-200 border-t-indigo-600" />
            Planning your {typeName.toLowerCase()}. This can take up to a minute.
          </div>
        ) : outline ? (
          <>
            {outline.notice && <div className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-800">{outline.notice}</div>}
            <div className="flex items-center justify-between gap-3 text-sm text-slate-600">
              <span>Untick anything this job doesn't need. You can rename and price lines next.</span>
              <button onClick={plan} className="shrink-0 rounded-md border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700">
                Plan again
              </button>
            </div>
            {outline.phases.map((p) => {
              const keys = p.trades.map((t) => tradeKey(p.name, t.name));
              const on = keys.some((k) => !excluded.has(k));
              const position = chosen.findIndex((c) => c.name === p.name);
              const kept = keys.filter((k) => !excluded.has(k));
              return (
                <div key={p.name} className="rounded-lg border border-slate-200 bg-white">
                  <label className="flex items-center gap-3 bg-slate-50 px-4 py-2.5 font-semibold text-slate-900">
                    <input type="checkbox" className="h-5 w-5 shrink-0" checked={on} onChange={() => toggle(keys, !on)} />
                    {on ? phaseLabel(position, p.name) : <span className="text-slate-500">{p.name} (left out)</span>}
                  </label>
                  {p.trades.map((t) => {
                    const key = tradeKey(p.name, t.name);
                    return (
                      <label key={t.name} className="flex items-start gap-3 border-t border-slate-100 px-4 py-2">
                        <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0" checked={!excluded.has(key)} onChange={() => toggle([key], excluded.has(key))} />
                        <span className="min-w-0 text-sm text-slate-800">
                          {!excluded.has(key) && <span className="mr-2 font-semibold text-slate-500">{kept.indexOf(key) + 1}</span>}
                          {t.name}
                          <span className="block text-xs text-slate-500">
                            {t.lines.map((l) => (l.subLines?.length ? `${l.title} (${l.subLines.map((x) => x.title).join(", ")})` : l.title)).join(" · ")}
                          </span>
                        </span>
                      </label>
                    );
                  })}
                </div>
              );
            })}
          </>
        ) : (
          <button onClick={plan} className="rounded-md border border-slate-300 px-4 py-3 text-sm font-medium text-slate-700">
            Try planning again
          </button>
        ))}

      {step === 4 && (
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
                  {chosen.map((p, n) => (
                    <option key={p.name} value={`P:${p.name}`}>
                      Due before {phaseLabel(n, p.name)}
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
        </>
      )}

      {error && <div className="text-sm text-rose-600">{error}</div>}

      <div className="sticky bottom-0 -mx-1 flex justify-between gap-3 bg-slate-50 px-1 py-3">
        <button
          onClick={() => {
            setError(null);
            setStep((s) => s - 1);
          }}
          disabled={step === 0 || planning}
          className="rounded-md border border-slate-300 px-5 py-2.5 text-sm font-medium text-slate-700 disabled:opacity-40"
        >
          Back
        </button>
        {step < STEPS.length - 1 ? (
          <button
            onClick={next}
            disabled={step === 3 && (planning || !outline)}
            className="rounded-md bg-indigo-600 px-6 py-2.5 text-sm font-semibold text-white disabled:opacity-40"
          >
            {step === 2 ? "Plan estimate" : "Next"}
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
