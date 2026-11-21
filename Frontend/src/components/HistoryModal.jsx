import { useState, useEffect } from "react";
import "./HistoryModal.css";
import Icon from "./Icons";
import { fetchUserProjects, deleteProjectById } from "../api";

const formatDate = (isoStr) => {
  if (!isoStr) return "";
  try {
    return new Date(isoStr).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
  } catch {
    return isoStr;
  }
};

// Rendered only while open, so it loads once on mount.
export default function HistoryModal({ onClose, user, onLoadProject, onProjectsChange }) {
  const [projects, setProjects] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [error, setError] = useState("");
  const [deletingId, setDeletingId] = useState(null);

  useEffect(() => {
    let active = true;
    fetchUserProjects()
      .then((data) => active && setProjects(data?.projects || []))
      .catch(() => active && setError("Couldn’t load your saved websites. Close this and try again."))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, []);

  // Close on Escape
  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const handleDelete = async (project) => {
    if (!window.confirm(`Delete “${project.title}”? This can’t be undone.`)) return;
    setDeletingId(project.id);
    try {
      await deleteProjectById(project.id);
      const next = projects.filter((p) => p.id !== project.id);
      setProjects(next);
      onProjectsChange?.(next);
    } catch (err) {
      setError(err.detail || "Couldn’t delete that website. Check your connection and try again.");
    } finally {
      setDeletingId(null);
    }
  };

  const handleOpen = (project) => {
    onLoadProject?.(project);
    onClose();
  };

  const q = searchQuery.trim().toLowerCase();
  const filtered = projects.filter((p) =>
    [p.title, p.category, p.location].some((v) => (v || "").toLowerCase().includes(q))
  );

  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div
        className="modal modal-wide"
        onMouseDown={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="history-title"
      >
        <button type="button" className="modal-close" onClick={onClose} aria-label="Close">
          <Icon name="x" />
        </button>

        <h2 id="history-title" className="modal-title">Saved websites</h2>
        <p className="modal-sub">
          {projects.length} saved · {user?.name || user?.email}
        </p>

        {projects.length > 4 && (
          <input
            type="search"
            name="history-filter"
            autoComplete="off"
            aria-label="Filter saved websites"
            className="input history-search"
            placeholder="Filter by name, category or location…"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        )}

        {error && (
          <div className="notice notice-error history-error" role="alert">
            <Icon name="alert" />
            <span>{error}</span>
          </div>
        )}

        <div className="history-body">
          {loading ? (
            <div className="history-skeleton" role="status" aria-label="Loading saved websites…">
              {[0, 1, 2].map((i) => (
                <span key={i} />
              ))}
            </div>
          ) : filtered.length === 0 ? (
            <p className="history-empty">
              {q ? "Nothing matches that filter." : "No saved websites yet. Build one and save it, and it’ll show up here."}
            </p>
          ) : (
            <ul className="history-list">
              {filtered.map((p, i) => (
                <li key={p.id} className="history-row reveal" style={{ "--i": i }}>
                  <button type="button" className="history-main" onClick={() => handleOpen(p)}>
                    <span className="history-name">{p.title}</span>
                    <span className="history-meta">{[p.category, p.location].filter(Boolean).join(" · ")}</span>
                  </button>
                  <span className="history-date tabular">{formatDate(p.updated_at || p.created_at)}</span>
                  <div className="history-actions">
                    <button type="button" className="btn btn-sm" onClick={() => handleOpen(p)}>
                      Open
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost history-delete"
                      disabled={deletingId === p.id}
                      onClick={() => handleDelete(p)}
                      aria-label={`Delete ${p.title}`}
                      title="Delete"
                    >
                      {deletingId === p.id ? <span className="spinner" /> : <Icon name="trash" />}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
