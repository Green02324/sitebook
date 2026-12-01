// A job's change orders: create one, print it for the client to sign, edit it.
// Its figures flow into the estimate, actuals and reports on their own.

import { useEffect, useState } from "react";
import { Navigate, useOutletContext } from "react-router-dom";
import { api, fetchBlob } from "../../api";
import { useView, withViewParams } from "../../context/ViewContext";
import { ChangeOrderSheet } from "../../components/ChangeOrderSheet";
import { formatCents } from "../../lib/money";
import { formatDay } from "../../lib/consulting";
import { phaseLabel } from "../../lib/phase";
import type { ProjectDetailContext } from "../ProjectDetail";
import type { ChangeOrder, ProjectPlan } from "../../types";

const card = "rounded-lg border border-slate-200 bg-white";

export function ChangeOrdersTab() {
  const { project } = useOutletContext<ProjectDetailContext>();
  return project.isPhased ? <ChangeOrders key={project.id} /> : <Navigate to="../estimate" replace />;
}

function ChangeOrders() {
  const { project, readOnly, reloadCategories, tradesVersion } = useOutletContext<ProjectDetailContext>();
  const view = useView();
  const base = `/projects/${project.id}/change-orders`;
  const [plan, setPlan] = useState<ProjectPlan | null>(null);
  const [error, setError] = useState<string | null>(null);
  // "new" while creating one.
  const [editing, setEditing] = useState<ChangeOrder | "new" | null>(null);

  useEffect(() => {
    api
      .get<ProjectPlan>(withViewParams(`/projects/${project.id}/plan`, view))
      .then(setPlan)
      .catch((e) => setError((e as Error).message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.id, view.targetUserId, view.readOnly, tradesVersion]);

  async function print(id: string) {
    const tab = window.open("", "_blank");
    try {
      const url = URL.createObjectURL(await fetchBlob(withViewParams(`${base}/${id}/pdf`, view)));
      if (tab) tab.location.href = url;
      else window.location.href = url;
    } catch (e) {
      tab?.close();
      setError((e as Error).message);
    }
  }

  if (!plan) return <div className="text-sm text-slate-500">{error ?? "Loading…"}</div>;

  const phaseName = (id: string | null) => {
    const i = plan.phases.findIndex((p) => p.id === id);
    return i < 0 ? "a removed phase" : phaseLabel(i, plan.phases[i].name);
  };

  return (
    <div className="flex flex-col gap-3">
      {plan.changeOrders.length > 0 && (
        <div className={`${card} flex items-center justify-between gap-3 px-4 py-3`}>
          <span className="text-sm text-slate-600">Added to the job</span>
          <span className="text-lg font-bold text-slate-900">{formatCents(plan.totals.changePriceCents)}</span>
        </div>
      )}

      {!readOnly && (
        <button
          onClick={() => setEditing("new")}
          disabled={plan.phases.length === 0}
          className="rounded-md bg-indigo-600 px-4 py-3 text-sm font-semibold text-white disabled:opacity-50"
        >
          Create change order
        </button>
      )}

      {error && <div className="rounded-md bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</div>}

      <div className={`${card} divide-y divide-slate-100`}>
        {plan.changeOrders.map((o) => (
          <div key={o.id} className="px-4 py-3">
            <div className="flex justify-between gap-3">
              <span className="text-sm font-semibold text-slate-900">{o.code}</span>
              <span className="text-sm font-semibold text-slate-900">{formatCents(o.priceCents)}</span>
            </div>
            <div className="whitespace-pre-line text-sm text-slate-700">{o.description}</div>
            <div className="text-xs text-slate-500">
              {formatDay(o.date)} · {phaseName(o.phaseId)} · due{" "}
              {o.timing === "SIGNING" ? "on signing" : o.timing === "END" ? "at end of job" : `before ${phaseName(o.duePhaseId)}`}
            </div>
            <div className="mt-1 flex gap-5 text-sm font-medium">
              <button onClick={() => print(o.id)} className="py-1 text-indigo-600">
                Print form to sign
              </button>
              {!readOnly && (
                <button onClick={() => setEditing(o)} className="py-1 text-slate-600">
                  Edit
                </button>
              )}
            </div>
          </div>
        ))}
        {plan.changeOrders.length === 0 && <div className="px-4 py-4 text-sm text-slate-500">No change orders on this job.</div>}
      </div>

      {editing && (
        <ChangeOrderSheet
          plan={plan}
          order={editing === "new" ? undefined : editing}
          onClose={() => setEditing(null)}
          onSave={async (body) => {
            setPlan(editing === "new" ? await api.post<ProjectPlan>(base, body) : await api.put<ProjectPlan>(`${base}/${editing.id}`, body));
            reloadCategories();
          }}
          onDelete={
            editing === "new"
              ? undefined
              : async () => {
                  setPlan(await api.delete<ProjectPlan>(`${base}/${editing.id}`));
                  reloadCategories();
                }
          }
        />
      )}
    </div>
  );
}
