import { useState, useEffect, useCallback } from "react";
import "./App.css";

import WebsitePreview from "./components/WebsitePreview";
import TemplateSelector from "./components/TemplateSelector";
import VoiceInput from "./components/VoiceInput";
import HistoryModal from "./components/HistoryModal";
import AuthModal from "./components/AuthModal";
import HeroDemo from "./components/HeroDemo";
import ThemeToggle from "./components/ThemeToggle";
import LiveBackground from "./components/LiveBackground";
import Icon from "./components/Icons";
import {
  checkHealth,
  extractBusinessInfo,
  updateBusinessInfo,
  generateWebsiteContent as apiGenerateWebsiteContent,
  fetchCurrentUser,
  logoutUser,
  saveProject,
  fetchUserProjects,
  API_BASE_URL,
} from "./api";

const REQUIRED_FIELDS = ["business_name", "category", "location", "contact"];

const FIELDS = [
  { key: "business_name", label: "Business name", required: true },
  { key: "category", label: "Type of business", required: true },
  { key: "location", label: "Location", required: true },
  { key: "contact", label: "Phone or email", required: true },
  { key: "hours", label: "Opening hours" },
  { key: "owner_name", label: "Owner" },
];

const FIELD_LABEL = Object.fromEntries(FIELDS.map((f) => [f.key, f.label]));

const QUESTIONS = {
  business_name: "What’s the name of your business?",
  category: "What kind of business is it?",
  location: "Where is it located?",
  contact: "What phone number or email should customers use?",
};

const STEPS = ["Describe", "Review", "Design", "Edit & export"];

const SAMPLE_PROMPTS = [
  {
    label: "Artisan café",
    text: "I run an artisan coffee roastery and bakery called Bean & Bloom in Bandra, Mumbai. We operate from 7:30 AM to 10:00 PM every day. We serve handcrafted espresso, single-origin pour-overs, organic sourdough croissants, and vegan pastries. Contact us at hello@beanandbloom.in.",
  },
  {
    label: "Cyber café (Hinglish)",
    text: "Mera naam Harsh hai. Mai Harsh Cyber Cafe chalata hu CG Road Ahmedabad mai. We are open 9:00 AM to 10:00 PM. Hum high-speed internet, color printing, document scanning, passport photo, aur online exam form submission services provide karte hai. Phone: +91 9876543210.",
  },
  {
    label: "Wellness spa",
    text: "We run a luxury holistic wellness and Ayurvedic therapy sanctuary called Nirvana Spa in Indiranagar, Bengaluru. Open Tuesday to Sunday from 8:00 AM to 8:30 PM. We offer deep tissue massage, organic herbal facials, steam baths, and sound meditation. Reach us at booking@nirvanaspa.com.",
  },
  {
    label: "Financial advisor",
    text: "Harsh Capital is a premier financial planning and wealth advisory firm located in Connaught Place, New Delhi. Open Monday to Friday 9:30 AM to 6:30 PM. We specialize in mutual fund portfolio management, tax advisory, retirement planning, and corporate insurance. Contact: contact@harshcapital.com.",
  },
];

const FEATURES = [
  { icon: "zap", title: "Seconds, not weeks", text: "Describe your business once. We extract the facts and write the copy." },
  { icon: "layers", title: "25 designs", text: "Styles tuned for restaurants, clinics, gyms, shops, salons, garages and more." },
  { icon: "download", title: "Yours to keep", text: "Edit any text, then download one HTML file you can host anywhere." },
];

// ----------------------------------------------------
// Client-side input checks
// Rejects keyboard mash, pure numbers, and off-topic prompts
// ----------------------------------------------------
function validateInputHeuristics(text) {
  const clean = text.trim();
  if (!clean) {
    return { valid: false, error: "Describe your business in a few sentences to get started." };
  }
  if (clean.length < 15) {
    return { valid: false, error: "That’s a bit short. Add your business name, what you offer, and where you are." };
  }
  if (/^[\d\s.,!?:;+\-()]+$/.test(clean)) {
    return { valid: false, error: "Please describe your business in words, not just numbers." };
  }

  const lower = clean.toLowerCase().replace(/[^a-z0-9]/g, "");
  const walks = ["asdfghjkl", "qwertyuiop", "zxcvbnm", "12345678", "09876543", "lkjhgfdsa", "poiuytrewq"];
  if (walks.some((walk) => lower.includes(walk))) {
    return { valid: false, error: "That looks like random keystrokes. Tell us about your actual business." };
  }

  if (/([a-zA-Z])\1{3,}/.test(clean)) {
    return { valid: false, error: "Your description has repeated characters. Tell us about your actual business." };
  }

  const words = clean.split(/\s+/).filter((w) => w.length >= 5);
  const gibberish = words.filter((w) => {
    const letters = w.replace(/[^a-zA-Z]/g, "");
    return letters.length >= 6 && !/[aeiouyAEIOUY]/.test(letters);
  });
  if (gibberish.length > 0 && gibberish.length >= words.length * 0.5) {
    return { valid: false, error: "We couldn’t make sense of that. Tell us about your actual business." };
  }

  const offTopic = [
    /^(who is|what is|tell me a joke|write python|how to code|who won)/i,
    /^(translate this|summarize|write an essay|solve this math)/i,
  ];
  if (offTopic.some((p) => p.test(clean))) {
    return { valid: false, error: "MakeSite builds websites for businesses. Describe your shop, practice, or service." };
  }

  return { valid: true };
}

// Pick a sensible starting template from the business category
function recommendTemplateForCategory(cat) {
  if (!cat) return "warm-artisan";
  const c = String(cat).toLowerCase();
  const has = (...words) => words.some((w) => c.includes(w));
  // Order matters: specific trades first, the broad "tech"/"it" match near the end.
  if (has("bakery", "cake", "dessert", "patisser", "pastry", "cupcake")) return "sugar-crumb";
  if (has("cafe", "coffee", "bistro", "tea", "chai")) return "warm-artisan";
  if (has("restaurant", "dhaba", "sweet", "mithai", "catering", "caterer", "kitchen", "food", "biryani")) return "spice-route";
  if (has("grocery", "kirana", "supermarket", "dairy", "vegetable", "fruit", "provision")) return "fresh-market";
  if (has("wedding", "event", "decor", "banquet", "jewel")) return "gala-events";
  if (has("salon", "beauty", "parlour", "parlor", "nail", "hair", "makeup", "bridal", "boutique", "fashion", "florist", "flower")) return "rose-atelier";
  if (has("pet", "vet", "groom", "kennel")) return "paws-care";
  if (has("clinic", "doctor", "pharma", "chemist", "medical", "dental", "dentist", "diagnostic", "hospital", "lab")) return "care-clinic";
  if (has("gym", "fitness", "martial", "dance", "crossfit", "boxing")) return "urban-fit";
  if (has("spa", "wellness", "yoga", "massage", "physio", "ayurved")) return "emerald-wellness";
  if (has("hotel", "homestay", "resort", "travel", "tour", "hostel", "guest house", "holiday", "beach")) return "coastal-breeze";
  if (has("real estate", "property", "realtor", "broker", "interior")) return "estate-prime";
  if (has("mobile", "phone", "laptop", "computer", "electronic", "appliance")) return "fix-point";
  if (has("car ", "bike", "auto", "garage", "mechanic", "tyre", "tire", "detailing", "motor")) return "torque-garage";
  if (has("photo", "video", "film", "camera")) return "pixel-studio";
  if (has("nursery", "plant", "garden", "landscap", "farm", "organic")) return "green-thumb";
  if (has("handicraft", "handloom", "textile", "saree", "sari", "pottery", "craft", "weav")) return "indigo-loom";
  if (has("construct", "contractor", "plumb", "electric", "repair", "hardware", "carpent", "weld", "workshop", "builder")) return "ironworks";
  if (has("tutor", "tuition", "school", "academy", "coaching", "classes", "education", "daycare", "training", "institute", "learning")) return "bright-academy";
  if (has("lawyer", "advocate", "legal", "law firm", "chartered", "accountant", "tax", "notary", "audit")) return "ledger-law";
  if (has("finance", "wealth", "capital", "consult", "advisory")) return "corporate-pro";
  if (has("tech", "cyber", "software", "dev", "it")) return "tech-bold";
  if (has("design", "studio")) return "minimal-clean";
  return "warm-artisan";
}

const hasValue = (v) => Boolean(v && String(v).trim());
const missingRequired = (data) => REQUIRED_FIELDS.filter((f) => !hasValue(data?.[f]));

function App() {
  const [description, setDescription] = useState("");
  const [descriptionError, setDescriptionError] = useState("");
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [loadingStage, setLoadingStage] = useState("");
  const [showWebsite, setShowWebsite] = useState(false);
  const [showTemplates, setShowTemplates] = useState(false);
  const [selectedTemplate, setSelectedTemplate] = useState("warm-artisan");
  const [recommendedTemplate, setRecommendedTemplate] = useState(null);
  const [websiteContent, setWebsiteContent] = useState(null);
  const [clarificationAnswer, setClarificationAnswer] = useState("");
  const [clarificationError, setClarificationError] = useState("");
  const [isValidatingClarification, setIsValidatingClarification] = useState(false);
  const [currentField, setCurrentField] = useState(null);
  const [backendOffline, setBackendOffline] = useState(false);
  const [isEditingInfo, setIsEditingInfo] = useState(false);
  const [user, setUser] = useState(null);
  const [projectCount, setProjectCount] = useState(0);
  const [authIntent, setAuthIntent] = useState(null); // null | "signin" | "save"
  const [showHistoryModal, setShowHistoryModal] = useState(false);
  const [isProjectSaved, setIsProjectSaved] = useState(false);
  const [toast, setToast] = useState(null); // { message, actionLabel?, onAction? }

  const showToast = useCallback((message, options = {}) => {
    const entry = { message, ...options, id: Date.now() };
    setToast(entry);
    setTimeout(() => {
      setToast((prev) => (prev?.id === entry.id ? null : prev));
    }, options.duration || 3200);
  }, []);

  const refreshProjects = useCallback(() => {
    fetchUserProjects()
      .then((res) => setProjectCount(res?.projects?.length || 0))
      .catch(() => {});
  }, []);

  // Warn before closing the tab while there is unsaved work
  const hasUnsavedWork = Boolean(result?.data) && !isProjectSaved;
  useEffect(() => {
    if (!hasUnsavedWork) return undefined;
    const onBeforeUnload = (e) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [hasUnsavedWork]);

  // Restore session and check the backend once on load
  useEffect(() => {
    fetchCurrentUser()
      .then((data) => {
        if (data?.user) {
          setUser(data.user);
          refreshProjects();
        }
      })
      .catch(() => {});

    checkHealth()
      .then((data) => setBackendOffline(!data))
      .catch(() => setBackendOffline(true));
  }, [refreshProjects]);

  const handleAuthSuccess = (authUser, savedProject) => {
    setUser(authUser);
    refreshProjects();
    if (savedProject) {
      setIsProjectSaved(true);
      showToast("Website saved to your account.");
    } else {
      showToast(`Signed in as ${authUser.name || authUser.email}.`);
    }
  };

  const handleLogout = async () => {
    await logoutUser();
    setUser(null);
    setProjectCount(0);
    showToast("Signed out.");
  };

  const handleLoadProjectFromHistory = (project) => {
    setResult({ data: project.business_data, missing_fields: [], is_complete: true });
    setWebsiteContent(project.website_content);
    setSelectedTemplate(project.template_id || "warm-artisan");
    setShowTemplates(false);
    setShowWebsite(true);
    setIsProjectSaved(true);
    showToast(`Opened “${project.title}”.`);
  };

  const persistProject = (data, content, templateId) =>
    saveProject({
      title: data.business_name || "My Website",
      category: data.category,
      location: data.location,
      templateId,
      businessData: data,
      websiteContent: content,
    });

  const handleSaveCurrentProject = async () => {
    if (!result?.data || !websiteContent) return;
    if (!user) {
      setAuthIntent("save");
      return;
    }
    try {
      await persistProject(result.data, websiteContent, selectedTemplate);
      setIsProjectSaved(true);
      refreshProjects();
      showToast("Saved.");
    } catch (err) {
      showToast(err?.detail || "Couldn’t save. Please try again.");
    }
  };

  // --------------------------------
  // Step 1 → 2: extract business details
  // --------------------------------
  const handleSubmit = async () => {
    const check = validateInputHeuristics(description);
    if (!check.valid) {
      setDescriptionError(check.error);
      return;
    }

    setLoading(true);
    setLoadingStage("Reading your description…");
    setDescriptionError("");
    setResult(null);
    setCurrentField(null);
    setClarificationAnswer("");
    setClarificationError("");
    setWebsiteContent(null);
    setIsProjectSaved(false);

    try {
      const data = await extractBusinessInfo(description);
      setResult(data);

      if (data.data?.category) {
        const rec = recommendTemplateForCategory(data.data.category);
        setSelectedTemplate(rec);
        setRecommendedTemplate(rec);
      }

      const missing = [...(data.missing_fields || [])];
      if (!hasValue(data.data?.contact) && !missing.includes("contact")) missing.push("contact");
      setCurrentField(missing[0] || null);
    } catch (err) {
      const ref = err.requestId ? ` (ref ${err.requestId})` : "";
      setDescriptionError(
        err.status && err.detail
          ? `${err.detail}${ref}`
          : `Can’t reach the MakeSite server at ${API_BASE_URL}. Make sure the backend is running.${ref}`
      );
      setResult(null);
    } finally {
      setLoading(false);
      setLoadingStage("");
    }
  };

  // Answer to a follow-up question about a missing field
  const handleClarificationSubmit = async () => {
    if (!clarificationAnswer.trim() || isValidatingClarification) return;
    setIsValidatingClarification(true);
    setClarificationError("");

    try {
      const data = await updateBusinessInfo(result.data, currentField, clarificationAnswer.trim());
      const missing = [...(data.missing_fields || [])];
      if (!hasValue(data.data?.contact) && !missing.includes("contact")) missing.push("contact");

      setResult({ ...result, data: data.data, missing_fields: missing, is_complete: missing.length === 0 });
      setClarificationAnswer("");
      setCurrentField(missing[0] || null);
    } catch (err) {
      const ref = err.requestId ? ` (ref ${err.requestId})` : "";
      setClarificationError(`${err.detail || "That doesn’t look right. Please try again."}${ref}`);
    } finally {
      setIsValidatingClarification(false);
    }
  };

  // --------------------------------
  // Step 2 → 3: generate site copy
  // --------------------------------
  const generateWebsiteContent = async () => {
    if (!result?.data) return;
    const missing = missingRequired(result.data);
    if (missing.length > 0) {
      setCurrentField(missing[0]);
      return;
    }

    setLoading(true);
    setLoadingStage("Writing your website…");

    try {
      const data = await apiGenerateWebsiteContent(result.data);
      setWebsiteContent(data.content);
    } catch (err) {
      console.error("Content generation error:", err);
      // Fallback copy so the user can still continue: restates their facts, invents nothing
      const d = result.data;
      const where = d.location ? ` in ${d.location}` : "";
      const products = (d.products || []).map((p) => String(p)).filter(Boolean);
      const offers = products.length ? ` We offer ${products.join(", ")}.` : "";
      setWebsiteContent({
        hero_title: d.business_name || "Welcome",
        hero_description: `${d.category || "Local business"}${where}.${offers}`,
        cta: "Get in touch",
        about: `${d.business_name || "We"} ${d.business_name ? "is" : "are"} a ${String(d.category || "local business").toLowerCase()}${where}.${offers}`,
        services: products.map((p) => ({ name: p, description: "" })),
        features: (d.highlights || []).filter(Boolean).map((h) => ({ title: String(h), description: `${String(h).replace(/\.$/, "")}.` })),
        faqs: [
          d.location && {
            question: "Where are you located?",
            answer: `We are in ${d.location}.${d.hours ? ` Opening hours: ${d.hours}.` : ""}`,
          },
          d.contact && { question: "How do I get in touch?", answer: `You can reach us at ${d.contact}.` },
        ].filter(Boolean),
      });
      showToast("Couldn’t reach the writer, so we started you with basic copy. You can edit everything.");
    } finally {
      setShowTemplates(true);
      setLoading(false);
      setLoadingStage("");
    }
  };

  const handleFieldChange = (field, value) => {
    setResult((prev) => {
      const data = { ...prev.data, [field]: value };
      const missing = missingRequired(data);
      return { ...prev, data, missing_fields: missing, is_complete: missing.length === 0 };
    });
  };

  const [newHighlight, setNewHighlight] = useState("");
  const addHighlight = () => {
    const text = newHighlight.trim().replace(/\s+/g, " ");
    if (!text) return;
    const list = result?.data?.highlights || [];
    if (!list.some((h) => h.toLowerCase() === text.toLowerCase())) {
      handleFieldChange("highlights", [...list, text[0].toUpperCase() + text.slice(1)].slice(0, 12));
    }
    setNewHighlight("");
  };
  const removeHighlight = (index) =>
    handleFieldChange("highlights", (result?.data?.highlights || []).filter((_, i) => i !== index));

  const handleStartAgain = () => {
    setResult(null);
    setDescription("");
    setDescriptionError("");
    setShowWebsite(false);
    setShowTemplates(false);
    setWebsiteContent(null);
    setCurrentField(null);
    setClarificationAnswer("");
    setClarificationError("");
    setIsEditingInfo(false);
    setIsProjectSaved(false);
  };

  const openEditor = () => {
    setShowTemplates(false);
    setShowWebsite(true);
    if (user) {
      persistProject(result.data, websiteContent, selectedTemplate)
        .then(() => {
          setIsProjectSaved(true);
          refreshProjects();
        })
        .catch(() => {});
    } else {
      showToast("Want to keep this website?", {
        actionLabel: "Save it",
        onAction: () => setAuthIntent("save"),
        duration: 5000,
      });
    }
  };

  const goToStep = (index) => {
    if (index === 0) {
      setShowTemplates(false);
      setShowWebsite(false);
      setResult(null);
      setCurrentField(null);
    } else if (index === 1 && result?.data) {
      setShowTemplates(false);
      setShowWebsite(false);
    } else if (index === 2 && websiteContent) {
      setShowWebsite(false);
      setShowTemplates(true);
    } else if (index === 3 && websiteContent) {
      setShowTemplates(false);
      setShowWebsite(true);
    }
  };

  const activeStep = showWebsite ? 3 : showTemplates ? 2 : result?.data ? 1 : 0;
  const stepReachable = [true, Boolean(result?.data), Boolean(websiteContent), Boolean(websiteContent)];

  // Shared overlays
  const overlays = (
    <>
      <AuthModal
        isOpen={authIntent !== null}
        onClose={() => setAuthIntent(null)}
        onAuthSuccess={handleAuthSuccess}
        project={
          authIntent === "save"
            ? { businessData: result?.data, websiteContent, templateId: selectedTemplate }
            : null
        }
      />
      {showHistoryModal && user && (
        <HistoryModal
          onClose={() => setShowHistoryModal(false)}
          user={user}
          onLoadProject={handleLoadProjectFromHistory}
          onProjectsChange={(list) => setProjectCount(list.length)}
        />
      )}
      {toast && (
        <div className="toast" role="status" aria-live="polite" key={toast.id}>
          <span>{toast.message}</span>
          {toast.actionLabel && (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => {
                toast.onAction?.();
                setToast(null);
              }}
            >
              {toast.actionLabel}
            </button>
          )}
          <button type="button" className="toast-close" onClick={() => setToast(null)} aria-label="Dismiss">
            <Icon name="x" size={14} />
          </button>
        </div>
      )}
    </>
  );

  // --------------------------------
  // Step 4: editor (full screen)
  // --------------------------------
  if (showWebsite && result?.data) {
    return (
      <>
        <WebsitePreview
          businessData={result.data}
          websiteContent={websiteContent}
          templateId={selectedTemplate}
          onUpdateBusinessData={(data) => {
            setResult((prev) => ({ ...prev, data }));
            setIsProjectSaved(false);
          }}
          onUpdateWebsiteContent={(content) => {
            setWebsiteContent(content);
            setIsProjectSaved(false);
          }}
          onTemplateChange={setSelectedTemplate}
          onBack={() => goToStep(2)}
          user={user}
          onOpenHistoryModal={() => setShowHistoryModal(true)}
          onSaveCurrentProject={handleSaveCurrentProject}
          isProjectSaved={isProjectSaved}
        />
        {overlays}
      </>
    );
  }

  const filledCount = FIELDS.filter((f) => hasValue(result?.data?.[f.key])).length;
  const missing = result?.data ? missingRequired(result.data) : [];
  const readiness = Math.round(((REQUIRED_FIELDS.length - missing.length) / REQUIRED_FIELDS.length) * 100);

  return (
    <div className="studio">
      {activeStep < 2 && <LiveBackground />}
      <a href="#main-content" className="skip-link">
        Skip to content
      </a>

      <header className="studio-header">
        <div className="studio-header-inner">
          <button
            type="button"
            className="brand-btn"
            onClick={handleStartAgain}
            title="Start a new website"
            aria-label="MakeSite: start a new website"
          >
            <span className="wordmark brand-logo" aria-hidden="true">MakeSite</span>
          </button>

          <nav className="steps" aria-label="Progress">
            <ol>
              {STEPS.map((label, i) => (
                <li key={label}>
                  <button
                    type="button"
                    className={`step ${i === activeStep ? "is-current" : ""} ${i < activeStep ? "is-done" : ""}`}
                    disabled={!stepReachable[i] || i === activeStep}
                    aria-current={i === activeStep ? "step" : undefined}
                    onClick={() => goToStep(i)}
                  >
                    <span className="step-num">{i < activeStep ? <Icon name="check" size={12} /> : i + 1}</span>
                    <span className="step-label">{label}</span>
                  </button>
                </li>
              ))}
            </ol>
            <span className="steps-bar" style={{ "--progress": activeStep / (STEPS.length - 1) }} aria-hidden="true" />
          </nav>

          <div className="account">
            <ThemeToggle />
            {user ? (
              <>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShowHistoryModal(true)}>
                  <Icon name="folder" />
                  <span className="hide-sm">Saved</span>
                  {projectCount > 0 && <span className="count">{projectCount}</span>}
                </button>
                <span className="avatar" title={user.email} aria-hidden="true" translate="no">
                  {(user.name || user.email).charAt(0).toUpperCase()}
                </span>
                <button type="button" className="btn btn-ghost btn-sm" onClick={handleLogout} aria-label="Sign out" title="Sign out">
                  <Icon name="logOut" />
                </button>
              </>
            ) : (
              <button type="button" className="btn btn-sm" onClick={() => setAuthIntent("signin")}>
                Sign in
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="studio-main" id="main-content" tabIndex={-1}>
        {backendOffline && (
          <div className="notice notice-warn offline-notice" role="status">
            <Icon name="alert" />
            <span>
              <strong>Can’t reach the MakeSite server.</strong> Start the backend at {API_BASE_URL} and reload.
            </span>
          </div>
        )}

        {/* ============ STEP 1: DESCRIBE ============ */}
        {!result?.data && (
          <section className="describe" key="describe">
            <div className="describe-main">
            <span className="eyebrow reveal" style={{ "--i": 0 }}>
              <Icon name="sparkles" size={14} /> AI website builder for local businesses
            </span>
            <h1 className="hero-title reveal" style={{ "--i": 1 }}>
              Your business, <span className="gradient-text">online in a minute.</span>
            </h1>
            <p className="lede reveal" style={{ "--i": 2 }}>
              Tell us what you do in a few sentences, in English or Hinglish. We’ll write the copy,
              pick a design and hand you a website ready to publish.
            </p>

            <div className="composer glass reveal" style={{ "--i": 3 }}>
              <label htmlFor="business-description-input" className="sr-only">
                Business description
              </label>
              <textarea
                id="business-description-input"
                name="business-description"
                autoComplete="off"
                className="composer-input"
                placeholder="e.g. Sharma Hardware on MG Road, Pune. Paints, tools, plumbing and electrical supplies. Open 9 to 8, closed Sundays. Call 98220 12345…"
                value={description}
                onChange={(e) => {
                  setDescription(e.target.value);
                  if (descriptionError) setDescriptionError("");
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && !loading) handleSubmit();
                }}
                rows={5}
              />
              <div className="composer-bar">
                <VoiceInput
                  onTranscript={(text) => {
                    setDescription((prev) => (prev ? `${prev} ${text}` : text));
                    if (descriptionError) setDescriptionError("");
                  }}
                />
                <span className="composer-count">{description.length.toLocaleString()} chars · Ctrl&nbsp;+&nbsp;Enter</span>
                <button
                  type="button"
                  className="btn btn-accent btn-lg"
                  onClick={handleSubmit}
                  disabled={loading || !description.trim()}
                  id="extract-info-btn"
                >
                  {loading ? <span className="spinner" /> : <Icon name="sparkles" />}
                  {loading ? loadingStage : "Generate website"}
                </button>
              </div>
            </div>

            {descriptionError && (
              <div className="notice notice-error describe-error" role="alert">
                <Icon name="alert" />
                <span>{descriptionError}</span>
              </div>
            )}

            <div className="examples reveal" style={{ "--i": 4 }}>
              <span>Try:</span>
              {SAMPLE_PROMPTS.map((p) => (
                <button
                  key={p.label}
                  type="button"
                  className="chip"
                  onClick={() => {
                    setDescription(p.text);
                    setDescriptionError("");
                  }}
                >
                  {p.label}
                </button>
              ))}
            </div>

            </div>

            <div className="hero-side">
              <HeroDemo />
              <ul className="features">
                {FEATURES.map((f) => (
                  <li key={f.title} className="feature">
                    <span className="feature-icon">
                      <Icon name={f.icon} size={16} />
                    </span>
                    <strong>{f.title}</strong>
                    <p>{f.text}</p>
                  </li>
                ))}
              </ul>
            </div>
          </section>
        )}

        {/* ============ STEP 2: REVIEW ============ */}
        {result?.data && !showTemplates && (
          <section className="review" key="review">
            <div className="section-head reveal">
              <h1 className="page-title">Check the details</h1>
              <p className="lede">Here’s what we picked up. Whatever is here goes on your site, so fix anything that’s off.</p>
            </div>

            <div className="review-grid">
              <div className="panel glass reveal" style={{ "--i": 1 }}>
                <div className="panel-head">
                  <h2>Business details</h2>
                  <button
                    type="button"
                    className={`btn btn-sm ${isEditingInfo ? "btn-primary" : ""}`}
                    onClick={() => setIsEditingInfo(!isEditingInfo)}
                  >
                    {isEditingInfo ? <Icon name="check" /> : <Icon name="pencil" />}
                    {isEditingInfo ? "Done" : "Edit"}
                  </button>
                </div>

                <dl className="facts">
                  {FIELDS.map((f) => {
                    const value = result.data[f.key];
                    const filled = hasValue(value);
                    return (
                      <div key={f.key} className={`fact ${f.required && !filled ? "is-missing" : ""}`}>
                        <dt>
                          {f.label}
                          {f.required && !filled && <span className="tag-required">Required</span>}
                        </dt>
                        <dd>
                          {isEditingInfo ? (
                            <input
                              type="text"
                              name={f.key}
                              autoComplete="off"
                              className="input"
                              value={value || ""}
                              onChange={(e) => handleFieldChange(f.key, e.target.value)}
                              aria-label={f.label}
                            />
                          ) : (
                            <span className={filled ? "" : "fact-empty"}>{filled ? value : "Not provided"}</span>
                          )}
                        </dd>
                      </div>
                    );
                  })}
                </dl>

                <div className="offerings">
                  <h3>Products &amp; services</h3>
                  {result.data.products?.length > 0 ? (
                    <ul className="chips">
                      {result.data.products.map((item, i) => (
                        <li key={i} className="pop" style={{ "--i": i }}>
                          {item}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="muted">None listed, so your site won’t show a services section. Add them under Edit text in the editor if you want one.</p>
                  )}
                </div>

                <div className="offerings highlights-edit">
                  <h3>Good to know</h3>
                  <p className="muted highlights-hint">
                    Only facts you give us go on your site. Add anything customers should know, like free Wi-Fi, home delivery or
                    how long you’ve been open.
                  </p>
                  {result.data.highlights?.length > 0 && (
                    <ul className="chips chips-removable">
                      {result.data.highlights.map((item, i) => (
                        <li key={item} className="pop" style={{ "--i": i }}>
                          <span>{item}</span>
                          <button type="button" onClick={() => removeHighlight(i)} aria-label={`Remove ${item}`}>
                            <Icon name="x" size={12} />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                  <form
                    className="highlight-add"
                    onSubmit={(e) => {
                      e.preventDefault();
                      addHighlight();
                    }}
                  >
                    <label htmlFor="highlight-input" className="sr-only">
                      Add a fact customers should know
                    </label>
                    <input
                      id="highlight-input"
                      name="highlight"
                      type="text"
                      className="input"
                      autoComplete="off"
                      maxLength={120}
                      placeholder="e.g. Free parking for customers…"
                      value={newHighlight}
                      onChange={(e) => setNewHighlight(e.target.value)}
                    />
                    <button type="submit" className="btn" disabled={!newHighlight.trim()}>
                      <Icon name="plus" /> Add
                    </button>
                  </form>
                </div>

                {currentField && (
                  <div className="ask">
                    <label htmlFor="clarify-input" className="ask-q">
                      {QUESTIONS[currentField] || `Please add: ${FIELD_LABEL[currentField] || currentField}`}
                    </label>
                    <div className="ask-row">
                      <input
                        id="clarify-input"
                        name="clarify"
                        type="text"
                        autoComplete="off"
                        className={`input ${clarificationError ? "has-error" : ""}`}
                        value={clarificationAnswer}
                        onChange={(e) => {
                          setClarificationAnswer(e.target.value);
                          if (clarificationError) setClarificationError("");
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") handleClarificationSubmit();
                        }}
                        autoFocus
                        disabled={isValidatingClarification}
                      />
                      <VoiceInput
                        compact
                        onTranscript={(text) => {
                          setClarificationAnswer(text);
                          if (clarificationError) setClarificationError("");
                        }}
                      />
                      <button
                        type="button"
                        className="btn btn-primary"
                        onClick={handleClarificationSubmit}
                        disabled={isValidatingClarification || !clarificationAnswer.trim()}
                      >
                        {isValidatingClarification ? (
                          <>
                            <span className="spinner" aria-hidden="true" /> Checking…
                          </>
                        ) : (
                          "Add"
                        )}
                      </button>
                    </div>
                    {clarificationError && (
                      <div className="notice notice-error" role="alert">
                        <Icon name="alert" />
                        <span>{clarificationError}</span>
                      </div>
                    )}
                  </div>
                )}
              </div>

              <aside className="panel glass summary reveal" style={{ "--i": 2 }}>
                <div className="ring" style={{ "--pct": readiness }} role="img" aria-label={`${readiness}% ready`}>
                  <span>{readiness}%</span>
                </div>
                <div>
                  <h2>{missing.length === 0 ? "Ready to design" : "Almost there"}</h2>
                  <p className="muted">{filledCount} of {FIELDS.length} details filled in</p>
                </div>

                <ul className="checklist">
                  {REQUIRED_FIELDS.map((key) => {
                    const ok = hasValue(result.data[key]);
                    return (
                      <li key={key} className={ok ? "is-ok" : "is-missing"}>
                        <span className="checklist-mark">{ok ? <Icon name="check" size={13} /> : <Icon name="x" size={13} />}</span>
                        <span>{FIELD_LABEL[key]}</span>
                      </li>
                    );
                  })}
                </ul>

                {missing.length > 0 && !currentField && (
                  <button type="button" className="btn btn-block" onClick={() => setCurrentField(missing[0])}>
                    Add missing details
                  </button>
                )}

                <button
                  type="button"
                  className="btn btn-accent btn-lg btn-block"
                  onClick={generateWebsiteContent}
                  disabled={loading || Boolean(currentField) || missing.length > 0}
                  id="generate-website-btn"
                >
                  {loading ? <span className="spinner" /> : null}
                  {loading ? loadingStage : "Choose a design"}
                  {!loading && <Icon name="arrowRight" className="arrow" />}
                </button>

                <button type="button" className="btn btn-ghost btn-block" onClick={() => goToStep(0)}>
                  <Icon name="arrowLeft" /> Back to description
                </button>
              </aside>
            </div>
          </section>
        )}

        {/* ============ STEP 3: DESIGN ============ */}
        {showTemplates && result?.data && (
          <TemplateSelector
            selectedTemplate={selectedTemplate}
            recommendedTemplate={recommendedTemplate}
            onSelect={setSelectedTemplate}
            onContinue={openEditor}
            onBack={() => goToStep(1)}
          />
        )}
      </main>

      <footer className="studio-footer">
        <span>© {new Date().getFullYear()} MakeSite</span>
        <span>Your site is a single HTML file. Host it anywhere.</span>
      </footer>

      {overlays}
    </div>
  );
}

export default App;
