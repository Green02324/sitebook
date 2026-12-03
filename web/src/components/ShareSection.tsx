// "Share project" — in the Edit screen. The owner picks from the people the
// admin has listed as their usual collaborators; everyone on the job can see
// who else has it. One person owns a job; handing it over keeps the old owner
// on it as a collaborator.

import { useEffect, useState } from "react";
import { api } from "../api";
import { useAuth } from "../context/AuthContext";
import type { SharingState } from "../types";

export function ShareSection({ projectId, onOwnerChanged, onLeft }: { projectId: string; onOwnerChanged: () => void; onLeft: () => void }) {
  const { user } = useAuth();
  const [state, setState] = useState<SharingState | null>(null);
  const [pick, setPick] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .get<SharingState>(`/projects/${projectId}/sharing`)
      .then(setState)
      .catch((e) => setError((e as Error).message));
  }, [projectId]);

  async function run(work: () => Promise<SharingState | void>, after?: () => void) {
    setBusy(true);
    setError(null);
    try {
      const next = await work();
      if (next) setState(next);
      setPick("");
      after?.();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (!state) return <div className="mt-6 border-t border-slate-200 pt-4 text-sm text-slate-500">{error ?? "Loading sharing…"}</div>;

  const button = "rounded-md border px-2.5 py-1 text-xs font-medium disabled:opacity-50";
  return (
    <div className="mt-6 border-t border-slate-200 pt-4">
      <h3 className="text-base font-semibold text-slate-900">Share project</h3>
      <p className="mt-1 text-xs text-slate-500">
        {state.isOwner
          ? "People you share this job with can see and change everything on it. Every change is recorded on the History tab."
          : "This job is shared with you. Every change anyone makes is recorded on the History tab."}
      </p>

      <ul className="mt-3 flex flex-col divide-y divide-slate-100 rounded-md border border-slate-200">
        <li className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
          <span className="min-w-0">
            <span className="font-medium text-slate-900">{state.owner.name}</span>
            <span className="block truncate text-xs text-slate-500">{state.owner.email}</span>
          </span>
          <span className="shrink-0 rounded-sm bg-indigo-100 px-1.5 py-0.5 text-[11px] font-semibold text-indigo-800">Job owner</span>
        </li>
        {state.collaborators.map((p) => (
          <li key={p.id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
            <span className="min-w-0">
              <span className="font-medium text-slate-900">{p.name}</span>
              <span className="block truncate text-xs text-slate-500">{p.email}</span>
            </span>
            {state.isOwner && (
              <span className="flex shrink-0 gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    if (!confirm(`Make ${p.name} the job owner? You stay on the job as a collaborator, but only ${p.name} will be able to delete it or change who has it.`)) return;
                    run(() => api.post<SharingState>(`/projects/${projectId}/sharing/transfer`, { userId: p.id }), onOwnerChanged);
                  }}
                  className={`${button} border-indigo-300 text-indigo-600`}
                >
                  Make owner
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => run(() => api.delete<SharingState>(`/projects/${projectId}/sharing/${p.id}`))}
                  className={`${button} border-rose-300 text-rose-600`}
                >
                  Remove
                </button>
              </span>
            )}
          </li>
        ))}
        {state.collaborators.length === 0 && <li className="px-3 py-2 text-sm text-slate-500">Not shared with anyone yet.</li>}
      </ul>

      {state.isOwner ? (
        state.canAdd.length > 0 ? (
          <div className="mt-3 flex gap-2">
            <select
              value={pick}
              onChange={(e) => setPick(e.target.value)}
              aria-label="Person to share with"
              className="min-w-0 flex-1 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm"
            >
              <option value="">Pick someone…</option>
              {state.canAdd.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={!pick || busy}
              onClick={() => run(() => api.post<SharingState>(`/projects/${projectId}/sharing`, { userId: pick }))}
              className="shrink-0 rounded-md bg-indigo-600 px-4 py-1.5 text-sm font-medium text-white disabled:opacity-50"
            >
              Share
            </button>
          </div>
        ) : (
          <p className="mt-3 text-xs text-slate-500">
            {state.collaborators.length > 0 ? "Everyone on your collaborator list already has this job." : "You have no one on your collaborator list yet. Your admin sets that list."}
          </p>
        )
      ) : (
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            if (!confirm("Leave this job? You'll no longer see it.")) return;
            run(async () => {
              await api.delete(`/projects/${projectId}/sharing/${user!.id}`);
            }, onLeft);
          }}
          className={`${button} mt-3 border-slate-300 text-slate-700`}
        >
          Leave this job
        </button>
      )}
      {error && <div className="mt-2 text-sm text-rose-600">{error}</div>}
    </div>
  );
}
