import { useEffect, useState } from "react";
import "./AuthModal.css";
import Icon from "./Icons";
import { registerUser, loginUser, saveProject } from "../api";

/**
 * Sign-in / sign-up dialog.
 * When `project` is passed ({ businessData, websiteContent, templateId }),
 * the dialog is framed as "save this website" and saves it right after auth.
 */
export default function AuthModal({ isOpen, onClose, onAuthSuccess, project = null }) {
  const isSaveFlow = Boolean(project?.businessData && project?.websiteContent);
  const [mode, setMode] = useState(null); // null = default for the flow
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  // Close on Escape
  useEffect(() => {
    if (!isOpen) return undefined;
    const onKey = (e) => {
      if (e.key === "Escape" && !loading) {
        setError("");
        setMode(null);
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isOpen, loading, onClose]);

  if (!isOpen) return null;

  const activeMode = mode || (isSaveFlow ? "register" : "login");
  const isRegister = activeMode === "register";

  const handleClose = () => {
    setError("");
    setMode(null);
    onClose();
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");

    if (!email.trim() || !password.trim()) {
      setError("Please fill in your email and password.");
      return;
    }
    if (isRegister && !name.trim()) {
      setError("Please add your name.");
      return;
    }
    if (password.length < 6) {
      setError("Password must be at least 6 characters.");
      return;
    }

    setLoading(true);
    try {
      const authRes = isRegister
        ? await registerUser({ email: email.trim(), name: name.trim(), password: password.trim() })
        : await loginUser({ email: email.trim(), password: password.trim() });

      let savedProject = null;
      if (isSaveFlow) {
        try {
          savedProject = await saveProject({
            title: project.businessData.business_name || "My Website",
            category: project.businessData.category,
            location: project.businessData.location,
            templateId: project.templateId,
            businessData: project.businessData,
            websiteContent: project.websiteContent,
          });
        } catch (saveErr) {
          console.warn("Saving project after sign-in failed:", saveErr);
        }
      }

      onAuthSuccess?.(authRes.user, savedProject);
      handleClose();
    } catch (err) {
      setError(err.detail || err.message || "Couldn’t sign you in. Check your details and try again.");
    } finally {
      setLoading(false);
    }
  };

  const businessName = project?.businessData?.business_name;
  const title = isSaveFlow ? "Save your website" : isRegister ? "Create your account" : "Welcome back";
  const subtitle = isSaveFlow
    ? `Create a free account to keep ${businessName ? `“${businessName}”` : "this website"} and edit it later.`
    : isRegister
      ? "Keep your websites in one place and edit them any time."
      : "Sign in to open your saved websites.";

  return (
    <div className="modal-backdrop" onMouseDown={handleClose}>
      <div
        className="modal"
        onMouseDown={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="auth-title"
      >
        <button type="button" className="modal-close" onClick={handleClose} aria-label="Close">
          <Icon name="x" />
        </button>

        <h2 id="auth-title" className="modal-title">{title}</h2>
        <p className="modal-sub">{subtitle}</p>

        <div className="segmented auth-tabs" role="group" aria-label="Account">
          <button
            type="button"
            aria-pressed={!isRegister}
            className={!isRegister ? "active" : ""}
            onClick={() => {
              setMode("login");
              setError("");
            }}
          >
            Sign in
          </button>
          <button
            type="button"
            aria-pressed={isRegister}
            className={isRegister ? "active" : ""}
            onClick={() => {
              setMode("register");
              setError("");
            }}
          >
            Create account
          </button>
        </div>

        <form onSubmit={handleSubmit} className="auth-form">
          {isRegister && (
            <div className="reveal">
              <label className="label" htmlFor="auth-name">Name</label>
              <input
                id="auth-name"
                name="name"
                className="input"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                autoComplete="name"
              />
            </div>
          )}

          <div>
            <label className="label" htmlFor="auth-email">Email</label>
            <input
              id="auth-email"
              name="email"
              className="input"
              type="email"
              inputMode="email"
              spellCheck={false}
              autoCapitalize="none"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="email"
              required
            />
          </div>

          <div>
            <label className="label" htmlFor="auth-password">Password</label>
            <input
              id="auth-password"
              name="password"
              className="input"
              type="password"
              placeholder={isRegister ? "At least 6 characters…" : ""}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete={isRegister ? "new-password" : "current-password"}
              required
            />
          </div>

          {error && (
            <div className="notice notice-error" role="alert">
              <Icon name="alert" />
              <span>{error}</span>
            </div>
          )}

          <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={loading}>
            {loading && <span className="spinner" aria-hidden="true" />}
            {loading
              ? "Please wait…"
              : isSaveFlow
                ? isRegister ? "Create account & save" : "Sign in & save"
                : isRegister ? "Create account" : "Sign in"}
          </button>
        </form>

        {isSaveFlow && (
          <p className="auth-skip">
            <button type="button" className="link-btn" onClick={handleClose}>
              Not now, keep working
            </button>
          </p>
        )}
      </div>
    </div>
  );
}
