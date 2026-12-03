// Every change made to the job, newest first: who, when, and what it was
// before and after. Anyone on the job can read it, so nobody is surprised.

import { useEffect, useMemo, useState } from "react";
import { useOutletContext } from "react-router-dom";
import { api } from "../../api";
import { useView, withViewParams } from "../../context/ViewContext";
import type { ProjectDetailContext } from "../ProjectDetail";
import type { HistoryEntry } from "../../types";

const FILTERS = ["All", "Estimate", "Actuals", "Change orders", "Project", "Sharing"] as const;
const AREA_STYLE: Record<HistoryEntry["area"], string> = {
  Estimate: "bg-indigo-100 text-indigo-800",
  Actuals: "bg-emerald-100 text-emerald-800",
  "Change orders": "bg-amber-100 text-amber-800",
  Project: "bg-slate-200 text-slate-700",
  Sharing: "bg-sky-100 text-sky-800",
};

const dayLabel = (iso: string) => new Date(iso).toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric", year: "numeric" });
const timeLabel = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

export function HistoryTab() {
  const { project } = useOutletContext<ProjectDetailContext>();
  const view = useView();
  const [entries, setEntries] = useState<HistoryEntry[] | null>(null);
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>("All");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .get<HistoryEntry[]>(withViewParams(`/projects/${project.id}/history`, view))
      .then(setEntries)
      .catch((e) => setError((e as Error).message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.id, view.targetUserId, view.readOnly]);

  const shown = useMemo(() => (entries ?? []).filter((e) => filter === "All" || e.area === filter), [entries, filter]);
  const days = useMemo(() => {
    const groups: { day: string; items: HistoryEntry[] }[] = [];
    for (const e of shown) {
      const day = dayLabel(e.createdAt);
      const last = groups[groups.length - 1];
      if (last && last.day === day) last.items.push(e);
      else groups.push({ day, items: [e] });
    }
    return groups;
  }, [shown]);

  if (!entries) return <div className="text-sm text-slate-500">{error ?? "Loading…"}</div>;

  return (
    <div className="flex flex-col gap-4">
      <p className="text-xs text-slate-500">Everything anyone changes on this job is written down here. Changes made before this tab was added aren't listed.</p>
      <div className="flex gap-1.5 overflow-x-auto pb-1">
        {FILTERS.map((f) => (
          <button
            key={f}
            onClick={() => setFilter(f)}
            className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold ${filter === f ? "bg-indigo-600 text-white" : "bg-slate-200 text-slate-700 hover:bg-slate-300"}`}
          >
            {f}
          </button>
        ))}
      </div>

      {days.length === 0 && <div className="rounded-lg border border-slate-200 bg-white px-4 py-6 text-center text-sm text-slate-500">Nothing here yet.</div>}
      {days.map((group) => (
        <div key={group.day}>
          <h2 className="mb-2 text-sm font-semibold text-slate-700">{group.day}</h2>
          <ul className="flex flex-col divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white">
            {group.items.map((e) => (
              <li key={e.id} className="flex flex-col gap-1 px-4 py-3">
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                  <span className="font-semibold text-slate-900">{e.actorName}</span>
                  <span>{timeLabel(e.createdAt)}</span>
                  <span className={`rounded-sm px-1.5 py-0.5 text-[11px] font-semibold ${AREA_STYLE[e.area]}`}>{e.area}</span>
                </div>
                <div className="text-sm text-slate-800">{e.summary}</div>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
