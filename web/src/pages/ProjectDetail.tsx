import { useEffect, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate, useParams } from "react-router-dom";
import { api, fetchBlob } from "../api";
import { useView, withViewParams } from "../context/ViewContext";
import { ProjectStatusBadge } from "../components/ProjectStatusBadge";
import { Modal } from "../components/Modal";
import { ProjectForm, type ProjectFormPayload } from "../components/ProjectForm";
import { BackLink } from "../components/BackLink";
import { ShareSection } from "../components/ShareSection";
import { formatCents } from "../lib/money";
import { mapsUrl } from "../lib/maps";
import { phaseLabel } from "../lib/phase";
import type { Category, Project, ProjectPlan } from "../types";

function basePath(readOnly: boolean, targetUserId: string): string {
  return readOnly ? `/admin/users/${targetUserId}` : "";
}

export interface ProjectDetailContext {
  project: Project;
  categories: Category[];
  reloadCategories: () => void;
  readOnly: boolean;
  // Bumped when trades change from the header, so the open tab re-reads.
  tradesVersion: number;
}

export function ProjectDetail() {
  const { projectId } = useParams<{ projectId: string }>();
  const view = useView();
  const navigate = useNavigate();
  const location = useLocation();
  const [project, setProject] = useState<Project | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [showSettings, setShowSettings] = useState(false);
  const [tradesVersion, setTradesVersion] = useState(0);
  const [showEdit, setShowEdit] = useState(false);
  const [showDelete, setShowDelete] = useState(false);
  const [printing, setPrinting] = useState(false);

  // Which child tab is showing, read from the URL rather than tracked in
  // state so a direct link or a back/forward step stays in sync.
  const activeTab: "estimate" | "change-orders" | "actuals" | "comparison" | "reports" | "history" = location.pathname.endsWith("/history")
    ? "history"
    : location.pathname.endsWith("/reports")
    ? "reports"
    : location.pathname.endsWith("/change-orders")
    ? "change-orders"
    : location.pathname.endsWith("/actuals")
    ? "actuals"
    : location.pathname.endsWith("/comparison")
      ? "comparison"
      : "estimate";
  const [loading, setLoading] = useState(true);

  function loadCategories() {
    api.get<Category[]>(withViewParams(`/projects/${projectId}/categories`, view)).then(setCategories);
  }

  async function handleEdit(payload: ProjectFormPayload) {
    const updated = await api.put<Project>(`/projects/${projectId}`, payload);
    setProject(updated);
    setShowEdit(false);
  }

  // The header button follows whichever tab is open: the actuals report is a
  // page of its own, while estimate and comparison print straight to PDF.
  async function handlePrint() {
    // Open the tab synchronously, in direct response to the click, so the
    // browser doesn't treat it as a popup once the async fetch resolves.
    const pdfWindow = window.open("", "_blank");
    setPrinting(true);
    try {
      const blob = await fetchBlob(withViewParams(`/projects/${projectId}/${activeTab}/pdf`, view));
      const url = URL.createObjectURL(blob);
      if (pdfWindow) pdfWindow.location.href = url;
      else window.location.href = url;
    } finally {
      setPrinting(false);
    }
  }

  useEffect(() => {
    setLoading(true);
    Promise.all([
      api.get<Project>(withViewParams(`/projects/${projectId}`, view)),
      api.get<Category[]>(withViewParams(`/projects/${projectId}/categories`, view)),
    ])
      .then(([p, c]) => {
        setProject(p);
        setCategories(c);
      })
      .finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, view.targetUserId, view.readOnly]);

  if (loading || !project) {
    return <div className="text-sm text-slate-500">Loading…</div>;
  }

  const prefix = basePath(view.readOnly, view.targetUserId);
  const tabClass = ({ isActive }: { isActive: boolean }) =>
    // The tab you are on is a solid block, so it is plain which one it is.
    `flex-1 whitespace-nowrap rounded-md px-1 py-2 text-center text-[11px] font-semibold sm:flex-none sm:px-4 sm:text-sm ${isActive ? "bg-indigo-600 text-white" : "text-slate-600 hover:bg-slate-100"}`;

  const outletContext: ProjectDetailContext = { project, categories, reloadCategories: loadCategories, readOnly: view.readOnly, tradesVersion };

  return (
    <div className="flex flex-col gap-6">
      <div>
        <BackLink to={`${prefix}/projects`} label="Back to Projects" />
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-bold text-slate-900">{project.name}</h1>
            <ProjectStatusBadge status={project.status} />
          </div>
          {project.jobNumber && <div className="mt-1 text-xs font-medium text-slate-500">Job {project.jobNumber}</div>}
          {project.isOwner === false && project.ownerName && (
            <div className="mt-1 inline-block rounded-sm bg-sky-100 px-1.5 py-0.5 text-xs font-semibold text-sky-800">Shared with you · owner {project.ownerName}</div>
          )}
          {project.description && <p className="mt-1 whitespace-pre-line text-sm text-slate-500">{project.description}</p>}
          <ProjectInfoLine project={project} />
        </div>
        <div className="flex flex-wrap gap-2">
          {activeTab === "reports" || activeTab === "history" || activeTab === "change-orders" || (activeTab === "actuals" && project.isPhased) ? null : activeTab === "actuals" ? (
            <NavLink
              to={`${prefix}/projects/${projectId}/report`}
              className="rounded-md border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Report
            </NavLink>
          ) : activeTab === "estimate" && project.isPhased ? null : (
            <button
              onClick={handlePrint}
              disabled={printing}
              className="rounded-md border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              {printing ? "Preparing…" : activeTab === "comparison" ? "Print Comparison" : "Print Estimate"}
            </button>
          )}
          {!view.readOnly && (
            <button
              onClick={() => setShowEdit(true)}
              className="rounded-md border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Edit
            </button>
          )}
          {!view.readOnly && (
            <button
              onClick={() => setShowSettings(true)}
              className="rounded-md border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Categories
            </button>
          )}
          {!view.readOnly && project.isOwner !== false && (
            <button
              onClick={() => setShowDelete(true)}
              className="rounded-md border border-rose-300 px-3 py-1.5 text-sm font-medium text-rose-700 hover:bg-rose-50"
            >
              Delete
            </button>
          )}
        </div>
      </div>

      <div className="flex overflow-x-auto rounded-lg bg-slate-200 p-1 sm:w-fit sm:gap-1">
        <NavLink to="estimate" className={tabClass}>
          Estimator
        </NavLink>
        <NavLink to="actuals" className={tabClass}>
          Actuals
        </NavLink>
        {project.isPhased && (
          <NavLink to="change-orders" className={tabClass}>
            Change Orders
          </NavLink>
        )}
        <NavLink to="comparison" className={tabClass}>
          Comparison
        </NavLink>
        {project.isPhased && (
          <NavLink to="reports" className={tabClass}>
            Reports
          </NavLink>
        )}
        <NavLink to="history" className={tabClass}>
          History
        </NavLink>
      </div>

      <Outlet context={outletContext} />

      {showSettings && (
        <CategorySettingsModal
          project={project}
          categories={categories}
          onClose={() => setShowSettings(false)}
          onChanged={() => {
            loadCategories();
            setTradesVersion((v) => v + 1);
          }}
        />
      )}

      {showEdit && (
        <Modal title="Edit Project" onClose={() => setShowEdit(false)} wide>
          <ProjectForm initial={project} submitLabel="Save" onCancel={() => setShowEdit(false)} onSubmit={handleEdit} />
          {!view.readOnly && (
            <ShareSection
              projectId={project.id}
              onOwnerChanged={() => {
                setShowEdit(false);
                api.get<Project>(`/projects/${projectId}`).then(setProject);
              }}
              onLeft={() => navigate(`${prefix}/projects`)}
            />
          )}
        </Modal>
      )}

      {showDelete && <DeleteProjectModal project={project} onClose={() => setShowDelete(false)} onDeleted={() => navigate(`${prefix}/projects`)} />}
    </div>
  );
}

// startDate/targetCompletionDate are date-only columns, so they arrive as UTC
// midnight. Formatting them in local time renders the previous day for anyone
// west of UTC, so pin the display back to UTC.
function formatDateOnly(value: string): string {
  return new Date(value).toLocaleDateString(undefined, { timeZone: "UTC" });
}

function ProjectInfoLine({ project }: { project: Project }) {
  const hasClient = Boolean(project.clientName || project.clientPhone || project.clientEmail || project.address);
  const hasTerms = Boolean(project.startDate || project.targetCompletionDate || project.contractAmountCents != null);

  if (!hasClient && !hasTerms) return null;

  // Two columns side by side on anything wider than a phone; stacked below
  // that, so neither column wraps mid-item on a narrow screen. Bottom-aligned
  // once side by side — the terms column is shorter, and hanging it off the
  // top left it floating against the taller client block.
  return (
    <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-end sm:gap-12">
      {hasClient && (
        <div className="flex flex-col gap-0.5">
          {project.clientName && <span className="text-base font-bold text-slate-900">{project.clientName}</span>}
          {project.clientPhone && <span className="text-sm font-bold text-slate-700">{project.clientPhone}</span>}
          {project.clientEmail && <span className="text-xs text-slate-500">{project.clientEmail}</span>}
          {project.extraContacts?.map((c, i) => (
            <span key={i} className="text-sm text-slate-700">
              {[c.name, c.phone, c.email].filter(Boolean).join(" · ")}
            </span>
          ))}
          {project.address && (
            <a
              href={mapsUrl(project.address)}
              target="_blank"
              rel="noopener noreferrer"
              className="text-xs text-indigo-600 underline decoration-slate-300 underline-offset-2 hover:decoration-indigo-600"
            >
              {project.address}
            </a>
          )}
        </div>
      )}
      {hasTerms && (
        <div className="flex flex-col gap-0.5 text-xs text-slate-500">
          {project.startDate && <span>Start {formatDateOnly(project.startDate)}</span>}
          {project.targetCompletionDate && <span>Target {formatDateOnly(project.targetCompletionDate)}</span>}
          {project.contractAmountCents != null && <span>Contract {formatCents(project.contractAmountCents)}</span>}
        </div>
      )}
    </div>
  );
}

// Deleting a project cascades to every transaction and category recorded
// against it, so the dialog names what goes with it rather than asking a bare
// "are you sure?".
function DeleteProjectModal({ project, onClose, onDeleted }: { project: Project; onClose: () => void; onDeleted: () => void }) {
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleDelete() {
    setError(null);
    setDeleting(true);
    try {
      await api.delete(`/projects/${project.id}`);
      onDeleted();
    } catch (err) {
      setError((err as Error).message);
      setDeleting(false);
    }
  }

  return (
    <Modal title="Delete this project?" onClose={onClose}>
      <div className="flex flex-col gap-3">
        <p className="text-sm text-slate-700">
          <strong className="font-semibold text-slate-900">{project.name}</strong> will be permanently deleted.
        </p>
        <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">
          Every estimate and actual entry on this job goes with it, along with its categories. This can&rsquo;t be undone.
        </div>
        {error && <div className="text-sm text-rose-600">{error}</div>}
        <div className="mt-1 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-md border border-slate-300 px-4 py-1.5 text-sm font-medium text-slate-700">
            Cancel
          </button>
          <button
            type="button"
            onClick={handleDelete}
            disabled={deleting}
            className="rounded-md bg-rose-600 px-4 py-1.5 text-sm font-semibold text-white disabled:opacity-50"
          >
            {deleting ? "Deleting…" : "Delete project"}
          </button>
        </div>
      </div>
    </Modal>
  );
}

function CategorySettingsModal({
  project,
  categories,
  onClose,
  onChanged,
}: {
  project: Project;
  categories: Category[];
  onClose: () => void;
  onChanged: () => void;
}) {
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [newName, setNewName] = useState("");
  // Phased jobs: a new trade has to be put in one or more phases.
  const [phases, setPhases] = useState<ProjectPlan["phases"]>([]);
  const [chosen, setChosen] = useState<string[]>([]);
  const noun = "category";

  function loadPhases() {
    if (project.isPhased) api.get<ProjectPlan>(`/projects/${project.id}/plan`).then((p) => setPhases(p.phases)).catch(() => {});
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(loadPhases, [project.id]);

  async function handleAdd() {
    setError(null);
    const name = newName.trim();
    if (!name) return setError(`Name the new ${noun}.`);
    if (project.isPhased && chosen.length === 0) return setError("Tick at least one phase for it.");
    try {
      if (project.isPhased) {
        for (const phaseId of chosen) await api.post(`/projects/${project.id}/plan/phases/${phaseId}/trades`, { name });
      } else {
        await api.post(`/projects/${project.id}/categories`, { name });
      }
      setNewName("");
      setChosen([]);
      loadPhases();
      onChanged();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function handleRename(id: string) {
    setError(null);
    try {
      await api.put(`/projects/${project.id}/categories/${id}`, { name: renameValue });
      setRenamingId(null);
      loadPhases();
      onChanged();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function handleDelete(id: string) {
    setError(null);
    try {
      await api.delete(`/projects/${project.id}/categories/${id}`);
      onChanged();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <Modal title="Categories" onClose={onClose}>
      <div className="flex flex-col gap-2">
        <form
          className="flex flex-col gap-2 rounded-md border border-slate-200 p-3"
          onSubmit={(e) => {
            e.preventDefault();
            handleAdd();
          }}
        >
          <div className="flex gap-2">
            <div className="min-w-0 flex-1">
              <input
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-base sm:text-sm"
                placeholder={`Add a ${noun}`}
                aria-label={`New ${noun} name`}
              />
            </div>
            <button className="shrink-0 rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white">Add</button>
          </div>
          {project.isPhased && newName.trim() && (
            <div>
              <div className="text-xs font-medium text-slate-600">Which phase?</div>
              {phases.map((p, i) => (
                <label key={p.id} className="flex items-center gap-3 py-1 text-sm text-slate-800">
                  <input
                    type="checkbox"
                    className="h-5 w-5 shrink-0"
                    checked={chosen.includes(p.id)}
                    onChange={(e) => setChosen((ids) => (e.target.checked ? [...ids, p.id] : ids.filter((x) => x !== p.id)))}
                  />
                  {phaseLabel(i, p.name)}
                </label>
              ))}
            </div>
          )}
          {error && <div className="text-sm text-rose-600">{error}</div>}
        </form>
        {categories.map((c) => (
          <div key={c.id} className="flex items-center justify-between gap-2 rounded-md border border-slate-200 px-3 py-2">
            {renamingId === c.id ? (
              <input
                autoFocus
                value={renameValue}
                onChange={(e) => setRenameValue(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleRename(c.id)}
                className="flex-1 rounded-md border border-slate-300 px-2 py-1 text-sm"
              />
            ) : (
              <span className="min-w-0 text-sm text-slate-700">
                {c.name}
                {project.isPhased && (
                  <span className="block text-xs text-slate-500">
                    {phases
                      .map((p, i) => (p.trades.some((t) => t.categoryId === c.id) ? `Phase ${i + 1}` : null))
                      .filter(Boolean)
                      .join(", ") || "Not in a phase"}
                  </span>
                )}
              </span>
            )}
            <div className="flex gap-2 text-xs font-medium">
              {renamingId === c.id ? (
                <button onClick={() => handleRename(c.id)} className="text-indigo-600 hover:underline">
                  Save
                </button>
              ) : (
                <button
                  onClick={() => {
                    setRenamingId(c.id);
                    setRenameValue(c.name);
                  }}
                  className="text-indigo-600 hover:underline"
                >
                  Rename
                </button>
              )}
              <button onClick={() => handleDelete(c.id)} className="text-rose-600 hover:underline">
                Delete
              </button>
            </div>
          </div>
        ))}
        {categories.length === 0 && <div className="text-sm text-slate-500">None yet.</div>}
        <button type="button" onClick={onClose} className="mt-1 rounded-md border border-slate-300 px-4 py-2.5 text-sm font-medium text-slate-700">
          Done
        </button>
      </div>
    </Modal>
  );
}
