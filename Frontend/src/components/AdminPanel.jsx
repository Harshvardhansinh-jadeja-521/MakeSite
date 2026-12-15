import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import "./AdminPanel.css";
import Icon from "./Icons";
import logoImg from "../assets/logo-dark.png";
import { apiRequest } from "../api";

const KEY_STORAGE = "makesite_admin_key";
const TABS = [
  { id: "overview", label: "Overview", icon: "grid" },
  { id: "users", label: "Users", icon: "users" },
  { id: "projects", label: "Websites", icon: "layers" },
  { id: "prompts", label: "Prompts", icon: "message" },
];

const dateFmt = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
const formatDate = (iso) => {
  if (!iso) return "—";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : dateFmt.format(d);
};
const num = (n) => new Intl.NumberFormat().format(n ?? 0);

function adminFetch(key, path, options = {}) {
  return apiRequest(`/admin${path}`, {
    ...options,
    headers: { "X-Admin-Key": key, ...(options.headers || {}) },
  });
}

// ------------------------------------------------------------------
// Key gate
// ------------------------------------------------------------------
function AdminLogin({ onUnlock }) {
  const [key, setKey] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    if (!key.trim()) return;
    setLoading(true);
    setError("");
    try {
      await adminFetch(key.trim(), "/check");
      sessionStorage.setItem(KEY_STORAGE, key.trim());
      onUnlock(key.trim());
    } catch (err) {
      setError(err.status === 503 ? err.message : "That key isn’t right. Check ADMIN_KEY on the server and try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="admin-gate">
      <form className="admin-gate-card glass reveal" onSubmit={submit}>
        <img src={logoImg} alt="MakeSite" width={91} height={30} />
        <span className="admin-gate-icon">
          <Icon name="shield" size={22} />
        </span>
        <h1>Admin</h1>
        <p className="muted">Enter the admin key to continue.</p>
        <label className="label" htmlFor="admin-key">
          Admin key
        </label>
        <input
          id="admin-key"
          name="admin-key"
          type="password"
          className="input"
          autoComplete="current-password"
          spellCheck={false}
          value={key}
          onChange={(e) => setKey(e.target.value)}
        />
        {error && (
          <div className="notice notice-error" role="alert">
            <Icon name="alert" />
            <span>{error}</span>
          </div>
        )}
        <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={loading || !key.trim()}>
          {loading && <span className="spinner" aria-hidden="true" />}
          {loading ? "Checking…" : "Unlock"}
        </button>
      </form>
    </div>
  );
}

// ------------------------------------------------------------------
// Shared bits
// ------------------------------------------------------------------
function useAdminData(adminKey, path, onAuthFail) {
  const [version, setVersion] = useState(0);
  const [result, setResult] = useState({ key: null, data: null, error: "" });
  const requestKey = `${path}#${version}`;

  useEffect(() => {
    let live = true;
    adminFetch(adminKey, path)
      .then((data) => live && setResult({ key: requestKey, data, error: "" }))
      .catch((err) => {
        if (!live) return;
        if (err.status === 401) onAuthFail();
        else setResult({ key: requestKey, data: null, error: err.message || "Couldn’t load this. Try again." });
      });
    return () => {
      live = false;
    };
  }, [adminKey, path, requestKey, onAuthFail]);

  return {
    data: result.data,
    error: result.key === requestKey ? result.error : "",
    loading: result.key !== requestKey,
    reload: () => setVersion((v) => v + 1),
  };
}

function SearchBox({ value, onChange, placeholder }) {
  return (
    <label className="admin-search">
      <Icon name="search" />
      <span className="sr-only">Search</span>
      <input
        type="search"
        name="admin-search"
        autoComplete="off"
        className="input"
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}

function useDebounced(value, ms = 300) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

function Status({ loading, error, empty, emptyText }) {
  if (loading) return <div className="admin-skeleton" role="status" aria-label="Loading…"><span /><span /><span /></div>;
  if (error)
    return (
      <div className="notice notice-error" role="alert">
        <Icon name="alert" />
        <span>{error}</span>
      </div>
    );
  if (empty) return <p className="admin-empty">{emptyText}</p>;
  return null;
}

// ------------------------------------------------------------------
// Tabs
// ------------------------------------------------------------------
function Overview({ adminKey, onAuthFail }) {
  const { data, error, loading } = useAdminData(adminKey, "/overview", onAuthFail);
  if (loading || error) return <Status loading={loading} error={error} />;

  const stats = [
    { label: "Users", value: data.users, sub: `+${num(data.new_users_7d)} this week`, icon: "users" },
    { label: "Saved websites", value: data.projects, sub: `+${num(data.new_projects_7d)} this week`, icon: "layers" },
    { label: "Prompts logged", value: data.prompts.total_prompts, sub: `${num(data.prompts_7d)} this week`, icon: "message" },
    {
      label: "AI success rate",
      value: data.prompts.total_prompts
        ? `${Math.round((data.prompts.successful_prompts / data.prompts.total_prompts) * 100)}%`
        : "—",
      sub: `${num(data.prompts.successful_prompts)} succeeded`,
      icon: "zap",
    },
  ];
  const maxTpl = Math.max(1, ...data.templates.map((t) => t.count));
  const types = Object.entries(data.prompts.breakdown_by_type || {});

  return (
    <div className="admin-overview">
      <div className="admin-stats">
        {stats.map((s, i) => (
          <div key={s.label} className="admin-stat glass pop" style={{ "--i": i }}>
            <span className="admin-stat-icon">
              <Icon name={s.icon} size={18} />
            </span>
            <span className="admin-stat-label">{s.label}</span>
            <strong className="admin-stat-value tabular">{typeof s.value === "number" ? num(s.value) : s.value}</strong>
            <span className="muted">{s.sub}</span>
          </div>
        ))}
      </div>

      <div className="admin-cols">
        <section className="panel glass reveal" style={{ "--i": 4 }}>
          <h2>Designs in saved websites</h2>
          {data.templates.length === 0 ? (
            <p className="admin-empty">No saved websites yet.</p>
          ) : (
            <ul className="admin-bars">
              {data.templates.map((t) => (
                <li key={t.template_id}>
                  <span className="admin-bar-label">{t.template_id}</span>
                  <span className="admin-bar">
                    <span style={{ width: `${(t.count / maxTpl) * 100}%` }} />
                  </span>
                  <span className="tabular">{num(t.count)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="panel glass reveal" style={{ "--i": 5 }}>
          <h2>Newest users</h2>
          {data.recent_users.length === 0 ? (
            <p className="admin-empty">No sign-ups yet.</p>
          ) : (
            <ul className="admin-list">
              {data.recent_users.map((u) => (
                <li key={u.id}>
                  <span className="admin-avatar" aria-hidden="true">
                    {(u.name || u.email).charAt(0).toUpperCase()}
                  </span>
                  <span className="admin-list-main">
                    <strong>{u.name}</strong>
                    <span className="muted">{u.email}</span>
                  </span>
                  <span className="muted tabular">{formatDate(u.created_at)}</span>
                </li>
              ))}
            </ul>
          )}
          {types.length > 0 && (
            <>
              <h3>Prompts by step</h3>
              <ul className="chips">
                {types.map(([type, count]) => (
                  <li key={type}>
                    {type.replaceAll("_", " ")} · <span className="tabular">{num(count)}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      </div>
    </div>
  );
}

function Users({ adminKey, onAuthFail, notify }) {
  const [q, setQ] = useState("");
  const dq = useDebounced(q);
  const { data, error, loading, reload } = useAdminData(adminKey, `/users?q=${encodeURIComponent(dq)}`, onAuthFail);
  const users = data?.users || [];

  const remove = async (u) => {
    if (!window.confirm(`Delete ${u.email} and their ${u.project_count} saved website(s)? This can’t be undone.`)) return;
    try {
      await adminFetch(adminKey, `/users/${u.id}`, { method: "DELETE" });
      notify(`Deleted ${u.email}.`);
      reload();
    } catch (err) {
      notify(err.message || "Couldn’t delete that user.");
    }
  };

  return (
    <section className="panel glass reveal">
      <div className="admin-panel-head">
        <h2>
          Users <span className="muted tabular">({num(users.length)})</span>
        </h2>
        <SearchBox value={q} onChange={setQ} placeholder="Search name or email…" />
      </div>
      <Status loading={loading} error={error} empty={!loading && users.length === 0} emptyText={q ? "No users match that search." : "No users yet."} />
      {!loading && users.length > 0 && (
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead>
              <tr>
                <th scope="col">User</th>
                <th scope="col">Joined</th>
                <th scope="col" className="num">Websites</th>
                <th scope="col">Last saved</th>
                <th scope="col"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id}>
                  <td data-label="User">
                    <span className="admin-cell-user">
                      <span className="admin-avatar" aria-hidden="true">
                        {(u.name || u.email).charAt(0).toUpperCase()}
                      </span>
                      <span className="admin-list-main">
                        <strong>{u.name}</strong>
                        <span className="muted">{u.email}</span>
                      </span>
                    </span>
                  </td>
                  <td data-label="Joined" className="tabular">{formatDate(u.created_at)}</td>
                  <td data-label="Websites" className="num tabular">{num(u.project_count)}</td>
                  <td data-label="Last saved" className="tabular">{formatDate(u.last_active)}</td>
                  <td className="actions">
                    <button type="button" className="btn btn-ghost btn-sm admin-danger" onClick={() => remove(u)} aria-label={`Delete ${u.email}`}>
                      <Icon name="trash" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function ProjectDetail({ adminKey, id, onClose }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    adminFetch(adminKey, `/projects/${id}`).then(setData).catch((e) => setError(e.message));
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [adminKey, id, onClose]);

  return createPortal(
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div className="modal modal-wide admin-detail" role="dialog" aria-modal="true" aria-labelledby="admin-detail-title" onMouseDown={(e) => e.stopPropagation()}>
        <button type="button" className="modal-close" onClick={onClose} aria-label="Close">
          <Icon name="x" />
        </button>
        {error && <p className="notice notice-error">{error}</p>}
        {!data && !error && <Status loading />}
        {data && (
          <>
            <h2 id="admin-detail-title" className="modal-title">{data.title}</h2>
            <p className="modal-sub">
              {data.owner_email} · {data.template_id} · updated {formatDate(data.updated_at)}
            </p>
            <h3>Business details</h3>
            <pre className="admin-json">{JSON.stringify(data.business_data, null, 2)}</pre>
            <h3>Website content</h3>
            <pre className="admin-json">{JSON.stringify(data.website_content, null, 2)}</pre>
          </>
        )}
      </div>
    </div>,
    document.body
  );
}

function Projects({ adminKey, onAuthFail, notify }) {
  const [q, setQ] = useState("");
  const [openId, setOpenId] = useState(null);
  const dq = useDebounced(q);
  const { data, error, loading, reload } = useAdminData(adminKey, `/projects?q=${encodeURIComponent(dq)}`, onAuthFail);
  const projects = data?.projects || [];
  const closeDetail = useCallback(() => setOpenId(null), []);

  const remove = async (p) => {
    if (!window.confirm(`Delete “${p.title}” (owned by ${p.owner_email})? This can’t be undone.`)) return;
    try {
      await adminFetch(adminKey, `/projects/${p.id}`, { method: "DELETE" });
      notify(`Deleted “${p.title}”.`);
      reload();
    } catch (err) {
      notify(err.message || "Couldn’t delete that website.");
    }
  };

  return (
    <section className="panel glass reveal">
      <div className="admin-panel-head">
        <h2>
          Saved websites <span className="muted tabular">({num(projects.length)})</span>
        </h2>
        <SearchBox value={q} onChange={setQ} placeholder="Search name, category, place or owner…" />
      </div>
      <Status loading={loading} error={error} empty={!loading && projects.length === 0} emptyText={q ? "No websites match that search." : "No saved websites yet."} />
      {!loading && projects.length > 0 && (
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead>
              <tr>
                <th scope="col">Website</th>
                <th scope="col">Owner</th>
                <th scope="col">Design</th>
                <th scope="col">Updated</th>
                <th scope="col"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {projects.map((p) => (
                <tr key={p.id}>
                  <td data-label="Website">
                    <button type="button" className="admin-link" onClick={() => setOpenId(p.id)}>
                      <strong>{p.title}</strong>
                    </button>
                    <span className="muted admin-sub">{[p.category, p.location].filter(Boolean).join(" · ")}</span>
                  </td>
                  <td data-label="Owner">{p.owner_email}</td>
                  <td data-label="Design"><span className="admin-tag">{p.template_id}</span></td>
                  <td data-label="Updated" className="tabular">{formatDate(p.updated_at)}</td>
                  <td className="actions">
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => setOpenId(p.id)} aria-label={`View ${p.title}`}>
                      <Icon name="eye" />
                    </button>
                    <button type="button" className="btn btn-ghost btn-sm admin-danger" onClick={() => remove(p)} aria-label={`Delete ${p.title}`}>
                      <Icon name="trash" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {openId && <ProjectDetail adminKey={adminKey} id={openId} onClose={closeDetail} />}
    </section>
  );
}

const PROMPT_TYPES = [
  ["", "All"],
  ["initial_description", "Descriptions"],
  ["content_generation", "Content"],
  ["clarification", "Clarifications"],
  ["rephrase_section", "Rewrites"],
];

function Prompts({ adminKey, onAuthFail }) {
  const [type, setType] = useState("");
  const [page, setPage] = useState(0);
  const [expanded, setExpanded] = useState(null);
  const PAGE = 25;
  const { data, error, loading } = useAdminData(
    adminKey,
    `/prompts?limit=${PAGE}&offset=${page * PAGE}${type ? `&prompt_type=${type}` : ""}`,
    onAuthFail
  );
  const prompts = data?.prompts || [];

  return (
    <section className="panel glass reveal">
      <div className="admin-panel-head">
        <h2>Prompt log</h2>
        <div className="segmented" role="group" aria-label="Prompt type">
          {PROMPT_TYPES.map(([id, label]) => (
            <button
              key={id || "all"}
              type="button"
              className={type === id ? "active" : ""}
              aria-pressed={type === id}
              onClick={() => {
                setType(id);
                setPage(0);
              }}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <Status loading={loading} error={error} empty={!loading && prompts.length === 0} emptyText="No prompts logged here yet." />
      {!loading && prompts.length > 0 && (
        <ul className="admin-prompts">
          {prompts.map((p) => (
            <li key={p.id} className={p.is_successful ? "" : "is-failed"}>
              <button type="button" className="admin-prompt-head" onClick={() => setExpanded(expanded === p.id ? null : p.id)} aria-expanded={expanded === p.id}>
                <span className="admin-tag">{p.prompt_type.replaceAll("_", " ")}</span>
                {!p.is_successful && <span className="admin-tag admin-tag-fail">failed</span>}
                <span className="admin-prompt-text">{p.prompt_text}</span>
                <span className="muted tabular">{formatDate(p.created_at)}</span>
              </button>
              {expanded === p.id && (
                <div className="admin-prompt-body">
                  <h3>Prompt</h3>
                  <p>{p.prompt_text}</p>
                  {p.output_data && (
                    <>
                      <h3>Output</h3>
                      <pre className="admin-json">{JSON.stringify(p.output_data, null, 2)}</pre>
                    </>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      <div className="admin-pager">
        <button type="button" className="btn btn-sm" disabled={page === 0 || loading} onClick={() => setPage((n) => n - 1)}>
          <Icon name="arrowLeft" /> Newer
        </button>
        <span className="muted tabular">Page {page + 1}</span>
        <button type="button" className="btn btn-sm" disabled={prompts.length < PAGE || loading} onClick={() => setPage((n) => n + 1)}>
          Older <Icon name="arrowRight" />
        </button>
      </div>
    </section>
  );
}

// ------------------------------------------------------------------
// Shell
// ------------------------------------------------------------------
export default function AdminPanel() {
  const [adminKey, setAdminKey] = useState(() => sessionStorage.getItem(KEY_STORAGE) || "");
  const [tab, setTab] = useState(() => new URLSearchParams(location.search).get("tab") || "overview");
  const [toast, setToast] = useState("");

  useEffect(() => {
    document.title = "Admin · MakeSite";
    const meta = document.createElement("meta");
    meta.name = "robots";
    meta.content = "noindex, nofollow";
    document.head.appendChild(meta);
    return () => meta.remove();
  }, []);

  useEffect(() => {
    if (!toast) return undefined;
    const t = setTimeout(() => setToast(""), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  const signOut = useCallback(() => {
    sessionStorage.removeItem(KEY_STORAGE);
    setAdminKey("");
  }, []);

  const selectTab = (id) => {
    setTab(id);
    const url = new URL(location.href);
    url.searchParams.set("tab", id);
    history.replaceState(null, "", url);
  };

  if (!adminKey) return <AdminLogin onUnlock={setAdminKey} />;

  const props = { adminKey, onAuthFail: signOut, notify: setToast };

  return (
    <div className="admin">
      <header className="admin-header">
        <div className="admin-brand">
          <img src={logoImg} alt="MakeSite" width={91} height={30} />
          <span className="admin-badge">
            <Icon name="shield" size={13} /> Admin
          </span>
        </div>
        <nav className="admin-tabs" aria-label="Admin sections">
          {TABS.map((t) => (
            <button key={t.id} type="button" className={tab === t.id ? "active" : ""} aria-current={tab === t.id ? "page" : undefined} onClick={() => selectTab(t.id)}>
              <Icon name={t.icon} />
              <span>{t.label}</span>
            </button>
          ))}
        </nav>
        <div className="admin-header-actions">
          <a className="btn btn-ghost btn-sm" href="/">
            <Icon name="arrowLeft" /> <span className="hide-sm">Studio</span>
          </a>
          <button type="button" className="btn btn-ghost btn-sm" onClick={signOut} aria-label="Lock admin" title="Lock admin">
            <Icon name="logOut" />
          </button>
        </div>
      </header>

      <main className="admin-main" key={tab}>
        {tab === "overview" && <Overview {...props} />}
        {tab === "users" && <Users {...props} />}
        {tab === "projects" && <Projects {...props} />}
        {tab === "prompts" && <Prompts {...props} />}
      </main>

      {toast && (
        <div className="toast" role="status" aria-live="polite">
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}
