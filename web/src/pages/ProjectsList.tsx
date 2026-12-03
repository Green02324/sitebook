import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../api";
import { useView, withViewParams } from "../context/ViewContext";
import { Modal } from "../components/Modal";
import { ProjectForm, type ProjectFormPayload } from "../components/ProjectForm";
import { ProjectStatusBadge, ProjectStatusSelect } from "../components/ProjectStatusBadge";
import { BackLink } from "../components/BackLink";
import { SORT_OPTIONS, sortProjects, type SortKey } from "../lib/sortProjects";
import { mapsUrl } from "../lib/maps";
import type { Project, ProjectStatus } from "../types";

function basePath(readOnly: boolean, targetUserId: string): string {
  return readOnly ? `/admin/users/${targetUserId}` : "";
}

export function ProjectsList() {
  const view = useView();
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const navigate = useNavigate();
  const [editingProject, setEditingProject] = useState<Project | null>(null);
  const [sortKey, setSortKey] = useState<SortKey>("name");
  const [savingStatusId, setSavingStatusId] = useState<string | null>(null);

  const sortedProjects = useMemo(() => sortProjects(projects, sortKey), [projects, sortKey]);

  function load() {
    setLoading(true);
    api
      .get<Project[]>(withViewParams("/projects", view))
      .then(setProjects)
      .finally(() => setLoading(false));
  }

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(load, [view.targetUserId, view.readOnly]);

  async function handleEdit(payload: ProjectFormPayload) {
    if (!editingProject) return;
    await api.put(`/projects/${editingProject.id}`, payload);
    setEditingProject(null);
    load();
  }

  // Optimistic: the badge switches immediately, and only rolls back if the
  // save actually fails — changing stage shouldn't feel like a page action.
  async function handleStatusChange(project: Project, status: ProjectStatus) {
    const previous = project.status;
    setProjects((current) => current.map((p) => (p.id === project.id ? { ...p, status } : p)));
    setSavingStatusId(project.id);
    try {
      await api.put(`/projects/${project.id}`, { status });
    } catch {
      setProjects((current) => current.map((p) => (p.id === project.id ? { ...p, status: previous } : p)));
    } finally {
      setSavingStatusId(null);
    }
  }

  const prefix = basePath(view.readOnly, view.targetUserId);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <BackLink to={`${prefix}/dashboard`} />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-slate-900">Projects</h1>
        <div className="flex items-center gap-2">
          <label htmlFor="project-sort" className="text-sm font-medium text-slate-600">
            Sort by
          </label>
          <select
            id="project-sort"
            value={sortKey}
            onChange={(e) => setSortKey(e.target.value as SortKey)}
            className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700"
          >
            {SORT_OPTIONS.map((o) => (
              <option key={o.key} value={o.key}>
                {o.label}
              </option>
            ))}
          </select>
          {!view.readOnly && (
            <button onClick={() => navigate("/projects/new")} className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white">
              New Project
            </button>
          )}
        </div>
      </div>

      {loading ? (
        <div className="text-sm text-slate-500">Loading…</div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {sortedProjects.map((p) => (
            <Link
              key={p.id}
              to={`${prefix}/projects/${p.id}`}
              className="relative flex flex-col gap-2 rounded-lg border border-slate-200 bg-white p-4 hover:shadow-md"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-slate-900">{p.name}</span>
                <div className="flex items-center gap-2">
                  {view.readOnly ? (
                    <ProjectStatusBadge status={p.status} />
                  ) : (
                    <ProjectStatusSelect status={p.status} disabled={savingStatusId === p.id} onChange={(s) => handleStatusChange(p, s)} />
                  )}
                  {!view.readOnly && (
                    <button
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setEditingProject(p);
                      }}
                      className="text-xs font-medium text-indigo-600 hover:underline"
                    >
                      Edit
                    </button>
                  )}
                </div>
              </div>
              {p.isOwner === false && p.ownerName && (
                <span className="self-start rounded-sm bg-sky-100 px-1.5 py-0.5 text-[11px] font-semibold text-sky-800">Shared with you · owner {p.ownerName}</span>
              )}
              {p.isOwner !== false && (p.sharedWithCount ?? 0) > 0 && (
                <span className="self-start rounded-sm bg-sky-100 px-1.5 py-0.5 text-[11px] font-semibold text-sky-800">Shared with {p.sharedWithCount}</span>
              )}
              {p.description && <p className="line-clamp-2 text-sm text-slate-500">{p.description}</p>}
              {p.clientName && <span className="text-xs text-slate-500">Client: {p.clientName}</span>}
              {p.address && (
                // The whole tile is already a Link, and nesting an anchor
                // inside one is invalid — so this opens the map itself and
                // stops the click from also navigating into the project.
                <button
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    window.open(mapsUrl(p.address!), "_blank", "noopener,noreferrer");
                  }}
                  className="self-start text-left text-xs text-indigo-600 underline decoration-slate-300 underline-offset-2 hover:decoration-indigo-600"
                >
                  {p.address}
                </button>
              )}
              <span className="text-xs text-slate-400">{p.isPhased ? (p.jobNumber ? `Job ${p.jobNumber}` : "") : `${p._count?.transactions ?? 0} transactions`}</span>
            </Link>
          ))}
          {projects.length === 0 && (
            <div className="col-span-full rounded-lg border border-dashed border-slate-300 p-8 text-center text-sm text-slate-500">
              No projects yet.
            </div>
          )}
        </div>
      )}

      {editingProject && (
        <Modal title="Edit Project" onClose={() => setEditingProject(null)} wide>
          <ProjectForm initial={editingProject} submitLabel="Save" onCancel={() => setEditingProject(null)} onSubmit={handleEdit} />
        </Modal>
      )}
    </div>
  );
}
